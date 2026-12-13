import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import vercelConfig from './vercel.json' with { type: 'json' }

const CUSTOMER_DATA_NEEDLES = [
  'Ferrell',
  'Hanna Ward',
  'Hannah Ward',
  '206732844',
  'AN14864224',
  '23929051',
  'cust_patricia',
  'patricia-ferrell',
]

/** Same paths as vercel.json so a direct visit in dev matches production. */
const LAUNCH_FILES: Record<string, string> = {
  '/video-studio': '/video-studio.html',
  '/video-studio/': '/video-studio.html',
  '/launch/gas-genie': '/gas-genie.html',
  '/launch/gas-genie/': '/gas-genie.html',
  '/launch/celebrity-solar': '/celebrity-solar.html',
  '/launch/celebrity-solar/': '/celebrity-solar.html',
  '/launch/hip-hop-solar': '/hip-hop-solar.html',
  '/launch/hip-hop-solar/': '/hip-hop-solar.html',
  '/launch/sport-and-solar': '/sport-and-solar.html',
  '/launch/sport-and-solar/': '/sport-and-solar.html',
  '/sport-and-solar': '/sport-and-solar.html',
  '/sport-and-solar/': '/sport-and-solar.html',
}

function serveLaunchPages() {
  return {
    name: 'serve-launch-pages',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = (req.url || '').split('?')[0]
        const file = LAUNCH_FILES[path]
        if (file) req.url = file
        next()
      })
    },
  }
}

function serveSharedMedia(): Plugin {
  const mediaAliases = new Map(
    vercelConfig.rewrites
      .filter(({ source, destination }) => source.startsWith('/assets-v2/') && destination.startsWith('/assets/'))
      .map(({ source, destination }) => [source, destination]),
  )

  function configure(server: ViteDevServer | PreviewServer) {
    server.middlewares.use((request, _response, next) => {
      const url = request.url ?? ''
      const path = url.split('?')[0]
      const destination = mediaAliases.get(path)
      if (destination) request.url = destination + url.slice(path.length)
      next()
    })
  }

  return {
    name: 'serve-shared-media',
    configureServer: configure,
    configurePreviewServer: configure,
  }
}

function denyPrivateAssets() {
  return {
    name: 'deny-private-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let path = req.url || ''
        try {
          path = decodeURIComponent(path)
        } catch {
          /* Keep the raw URL when it is not valid encoding. */
        }
        if (path.toLowerCase().includes('private-assets')) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        next()
      })
    },
  }
}

function rejectCustomerDataInBundle(): Plugin {
  return {
    name: 'reject-customer-data-in-bundle',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        const file = item as { fileName: string; type: string; code?: string; source?: string | Uint8Array }
        const name = (file.fileName || '').toLowerCase()
        const source = file.type === 'chunk'
          ? (file.code || '')
          : typeof file.source === 'string'
            ? file.source
            : ''
        for (const needle of CUSTOMER_DATA_NEEDLES) {
          if (name.includes(needle.toLowerCase()) || source.includes(needle)) {
            this.error(`Production bundle ${file.fileName} contains customer data (${needle}).`)
          }
        }
      }
    },
  }
}

function powerGenieApi() {
  return {
    name: 'powergenie-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        const route = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('route') || ''
        const assistant =
          path === '/api/video-studio' ||
          (path === '/api/assistant' && /^(chat|uploads|bill|bill-intake|lead|slots|hub-bill|visit|invite|workflow|proposal|conference|hub-access|smt|tesla\/(live|history)|sequence(\/(start|pause|resume))?|partner|partner-signup|unsubscribe)$/.test(route)) ||
          /^\/api\/(chat|uploads|bill|lead|slots|hub-bill|visit|invite|partner|partner-signup)$/.test(path) ||
          path.startsWith('/api/tesla') ||
          /^\/api\/sequence(\/(start|pause|resume))?$/.test(path) ||
          /^\/unsubscribe\/[^/]+$/.test(path)
        if (!assistant) return next()
        try {
          const mod = await server.ssrLoadModule('/server/node-handler.ts')
          await mod.handleNodeRequest(req, res)
        } catch (error) {
          console.error('api_dev_error', error instanceof Error ? error.name : 'unknown')
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ error: 'Something went wrong. Please try again.' }))
          } else {
            res.end()
          }
        }
      })
    },
  }
}

export default defineConfig({
  build: {
    rollupOptions: { input: { main: 'index.html', studio: 'video-studio.html' } },
  },
  publicDir: 'public',
  plugins: [
    denyPrivateAssets(),
    serveLaunchPages(),
    serveSharedMedia(),
    rejectCustomerDataInBundle(),
    react(),
    tailwindcss(),
    powerGenieApi(),
  ],
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private-assets/**'],
    },
  },
})
