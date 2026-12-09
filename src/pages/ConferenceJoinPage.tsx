import React, { useEffect, useRef, useState } from 'react';
import { Video, VideoOff } from 'lucide-react';
import ConferenceLobby from './ConferenceLobby';
import { ConferenceCall } from '../hub/ConferenceRoom';
import { conferenceApi, ConferenceError, type JoinInfo } from '../hub/conferenceApi';
import { Button, Notice, Spinner, inputClass, labelClass } from '../hub/ui';

export default function ConferenceJoinPage({ token }: { token: string | null }) {
  const [validInvite, setValidInvite] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [name, setName] = useState('');
  const [camera, setCamera] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [guestId, setGuestId] = useState<string | null>(null);
  const [join, setJoin] = useState<JoinInfo | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    document.title = 'Conference room — The Power Genie';
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);

  useEffect(() => {
    setValidInvite(false);
    setLoading(Boolean(token));
    setError(null);
    if (!token) return;
    let alive = true;
    conferenceApi.lobby(token).then(() => {
      if (!alive) return;
      setValidInvite(true);
      setLoading(false);
    }).catch((reason: Error) => {
      if (!alive) return;
      setError(reason.message);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [token]);

  useEffect(() => {
    if (!token || !guestId || join || denied || leaving) return;
    let alive = true;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const result = await conferenceApi.guest(token, guestId);
        if (!alive) return;
        setStatusError(null);
        if (result.status === 'admitted') {
          if (typeof result.startWithCamera === 'boolean') setCamera(result.startWithCamera);
          setJoin(result);
          return;
        }
        if (result.status === 'denied') {
          setDenied(true);
          return;
        }
      } catch {
        if (!alive) return;
        setStatusError('Trying to reconnect. Keep this page open.');
      }
      timer = window.setTimeout(() => void tick(), 2500);
    };
    void tick();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [token, guestId, join, denied, leaving]);

  const knock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || requesting) return;
    setError(null);
    setRequesting(true);
    try {
      const result = await conferenceApi.knock(token, name.trim(), camera);
      setGuestId(result.guestId);
    } catch (reason) {
      setError(reason instanceof ConferenceError ? reason.message : 'Could not join the waiting room.');
    } finally {
      setRequesting(false);
    }
  };

  if (join) {
    return (
      <ConferenceCall
        join={join}
        isHost={false}
        startWithCamera={camera === true}
        onLeave={() => { setJoin(null); setGuestId(null); }}
      />
    );
  }

  if (guestId && !denied && token) {
    return (
      <ConferenceLobby statusError={statusError} leaving={leaving} onLeave={() => {
        setLeaving(true);
        void conferenceApi.withdraw(token, guestId).then(() => {
          setGuestId(null);
          setError(null);
          setStatusError(null);
        }).catch(() => {
          setStatusError('Could not leave the queue. Please try again.');
        }).finally(() => setLeaving(false));
      }}>
        {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}
        <CameraChoice
          camera={camera}
          onChange={(next) => {
            setCamera(next);
            setError(null);
            void conferenceApi.setCamera(token, guestId, next).catch((reason: Error) => setError(reason.message));
          }}
        />
      </ConferenceLobby>
    );
  }

  return (
    <div className="pg-conference pg-lobby-entry min-h-[100dvh] font-[family:var(--sw-font-body)]">
      <main className="mx-auto flex min-h-[100dvh] w-full max-w-[500px] flex-col justify-start gap-4 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:justify-center sm:gap-5 sm:px-6 sm:pt-8">
        <div className="flex items-center gap-3">
          <img src="/assets/brand/power-genie-icon.png" alt="" className="h-10 w-10 rounded-xl bg-white/10 object-cover" />
          <div className="leading-tight">
            <p className="m-0 font-bold text-white">The Power Genie</p>
            <p className="m-0 mt-0.5 text-sm text-[#b7ddf5]">Sunrun conference room</p>
          </div>
        </div>
        <section className="pg-lobby-card w-full" aria-labelledby="guest-join-heading">
          <h1 id="guest-join-heading" className="m-0 text-[clamp(1.6rem,5vw,2.15rem)] font-bold leading-tight tracking-tight">
            Join your solar consultation
          </h1>
          {loading && <div className="mt-4 flex items-center gap-2 text-sm text-hub-soft" role="status"><Spinner />Checking your invitation…</div>}
          {!token && <div className="mt-4"><Notice tone="error">This invite link is incomplete. Ask Horace or Rory for a new one.</Notice></div>}
          {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
          {validInvite && !guestId && !denied && (
            <form className="mt-3 grid gap-4" onSubmit={(event) => void knock(event)}>
              <p className="m-0 text-sm leading-relaxed text-hub-soft">
                Horace or Rory will let you in. No account needed.
              </p>
              <div>
                <label htmlFor="guest-name" className={labelClass}>Your name</label>
                <input id="guest-name" required maxLength={40} autoComplete="name" placeholder="Enter your name" value={name} onChange={(event) => setName(event.target.value)} className={`${inputClass} text-base`} />
              </div>
              <CameraChoice camera={camera} onChange={setCamera} />
              <Button type="submit" className="w-full" disabled={requesting || !name.trim()}>
                {requesting ? 'Requesting access…' : 'Request to join'}
              </Button>
            </form>
          )}
          {denied && <div className="mt-5"><Notice tone="warn">The host did not let you in this time. Ask them for a new link if the call is still on.</Notice></div>}
        </section>
      </main>
    </div>
  );
}

const waitingRoomPoster = '/assets/conference/sunrun-waiting-room.webp';

function WaitingRoomVideo() {
  const [reduceMotion, setReduceMotion] = useState(true);
  const [clip, setClip] = useState('home');
  const clips = [
    { id: 'home', title: 'Your home, powered by the sun', src: '/assets-v2/vid/mobile/06-cta-loop.mp4', poster: '/assets-v2/stills/06-cta.webp' },
    { id: 'community', title: 'A brighter neighborhood', src: '/assets-v2/vid/mobile/05-community-loop.mp4', poster: '/assets-v2/stills/05-community.webp' },
    { id: 'welcome', title: 'Welcome · Sunrun and Power Genie', src: '/assets/conference/sunrun-waiting-room.mp4', poster: waitingRoomPoster },
    { id: 'battery', title: 'Explore battery storage', src: '/assets-v2/vid/mobile/03-battery-loop.mp4', poster: '/assets-v2/stills/03-battery.webp' },
  ];
  const selectedClip = clips.find((item) => item.id === clip)!;
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduceMotion(preference.matches);
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);

  const className = 'h-auto max-h-[60dvh] w-full max-w-5xl object-contain';

  return (
    <>
      <div className="pg-lobby-media-heading"><p className="pg-desk-eyebrow">WHILE YOU WAIT</p><h2>Meet your home’s next chapter.</h2><p>Explore solar and storage before your advisor joins.</p></div>
      <label className="pg-lobby-clip-label">Watch a short introduction<select aria-label="Waiting room clip" value={clip} onChange={(event) => setClip(event.target.value)}>{clips.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      {reduceMotion ? (
        <img
          src={selectedClip.poster}
          alt="Sunrun · Power Genie Conference"
          width={1599}
          height={900}
          className={className}
        />
      ) : (
        <video
          key={clip}
          src={selectedClip.src}
          poster={selectedClip.poster}
          aria-label="Sunrun waiting room and solar basics"
          width={960}
          height={540}
          className={className}
          autoPlay
          muted
          loop
          playsInline
          controls
        />
      )}
      <details className="w-full max-w-lg px-2 text-sm text-[#dbeafe]">
        <summary className="cursor-pointer">Read the solar tips</summary>
        <ul className="mb-0 mt-2 space-y-2 pl-5">
          <li>Panels turn sunlight into electricity. An inverter makes it usable at home.</li>
          <li>A battery can store extra solar energy for later, like after the sun goes down.</li>
          <li>Roof shade and how much electricity you use help determine system size.</li>
        </ul>
      </details>
    </>
  );
}

function CameraChoice({ camera, onChange }: { camera: boolean; onChange: (next: boolean) => void }) {
  return (
    <fieldset className="m-0 grid gap-2 border-0 p-0">
      <legend className={labelClass}>Camera</legend>
      <CameraOption
        selected={camera === true}
        label="Use my camera"
        detail="Turn it off anytime during the call."
        icon={<Video className="h-4 w-4" />}
      >
        <input type="radio" name="guest-camera" value="on" required checked={camera === true} onChange={() => onChange(true)} className="mt-1 h-4 w-4 accent-[#FF6B00]" />
      </CameraOption>
      <CameraOption
        selected={camera === false}
        label="Join without video"
        detail="You can still talk during the call."
        icon={<VideoOff className="h-4 w-4" />}
      >
        <input type="radio" name="guest-camera" value="off" required checked={camera === false} onChange={() => onChange(false)} className="mt-1 h-4 w-4 accent-[#FF6B00]" />
      </CameraOption>
      {camera && <CameraPreview />}
    </fieldset>
  );
}

function CameraOption({
  selected,
  label,
  detail,
  icon,
  children,
}: {
  selected: boolean;
  label: string;
  detail: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-hub-focus ${selected ? 'border-hub-accent-line bg-hub-accent-soft' : 'border-hub-line bg-hub-muted'}`}>
      {children}
      <span>
        <span className="flex items-center gap-1.5 font-bold">{icon} {label}</span>
        <span className="mt-0.5 block text-[0.84rem] leading-snug text-hub-soft">{detail}</span>
      </span>
    </label>
  );
}

function CameraPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    const devices = navigator.mediaDevices;
    if (!devices?.getUserMedia) {
      setProblem('Camera unavailable. Try allowing camera access or join without video.');
      return;
    }
    devices.getUserMedia({ video: true, audio: false }).then((next) => {
      if (cancelled) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = next;
      if (videoRef.current) {
        videoRef.current.srcObject = next;
        void videoRef.current.play();
      }
    }).catch(() => {
      if (!cancelled) setProblem('Camera unavailable. Try allowing camera access or join without video.');
    });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div>
      <video ref={videoRef} muted playsInline autoPlay aria-label="Camera preview" className="aspect-video w-full rounded-xl bg-black object-contain" />
      <p className="m-0 mt-1 text-[0.8rem] text-hub-soft">{problem || 'This preview is only on your phone or computer. Nobody else sees it yet.'}</p>
    </div>
  );
}
