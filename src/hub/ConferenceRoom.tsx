import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  LiveKitRoom,
  VideoConference,
  VideoTrack,
  useTracks,
  MediaDeviceSelect,
  useParticipants,
  useRemoteParticipants,
  useConnectionState,
  useRoomContext,
} from '@livekit/components-react';
import { ConnectionState, DisconnectReason, MediaDeviceFailure, Track, LocalAudioTrack } from 'livekit-client';
import '@livekit/components-styles';
import '@livekit/components-styles/prefabs';
import './conference.css';
import CallWrapUp from './CallWrapUp';
import ConferenceChatAlert from './ConferenceChatAlert';
import ConferenceGuide from './ConferenceGuide';
import EsiIdUsageLookup from '../components/dashboard/EsiIdUsageLookup';
import { BackgroundProcessor, supportsBackgroundProcessors } from '@livekit/track-processors';
import { Copy, FileText, MessageSquare, Sparkles, Video, X } from 'lucide-react';
import { lockPageScroll } from '../lib/scrollLock';
import type { Profile } from './Dashboard';
import { conferenceApi, ConferenceError, type JoinInfo, type WaitingGuest } from './conferenceApi';
import { classifyConferenceProblem, conferenceProblemCopy, type ConferenceProblem } from './conferenceSetup';
import { BrandMark, Button, Notice, Spinner } from './ui';
import './ConferenceRoom.css';

const ChatTab = lazy(() => import('./ChatTab'));
const COCINA_VOICE_ACCOUNT = 'roryulloa@gmail.com';
/** Desktop voice apps that feed the room through VB-CABLE. Both use CABLE Input → CABLE Output. */
const VOICE_AGENTS = {
  emilia: { name: 'Emilia Cruz', app: 'Cocina Voice', launcher: 'scratch/VozDesk/Open Cocina Voice.cmd', monitorOption: 'Also hear Emilia on my headphones' },
  rory: { name: 'Rory', app: 'Rory Voice', launcher: 'scratch/RoryVoice/Open Rory Voice.cmd', monitorOption: 'Also hear my voice on my headphones' },
} as const;
type VoiceAgentId = keyof typeof VOICE_AGENTS;

function inviteHref(path: string): string {
  return `${window.location.origin}${path}`;
}

export function ConferenceCall({
  join,
  isHost,
  customerId,
  startWithCamera = true,
  onLeave,
}: {
  join: JoinInfo;
  isHost: boolean;
  customerId?: string;
  /** Customers can join with the camera off and turn it on from the call bar. */
  startWithCamera?: boolean;
  onLeave: () => void;
}) {
  const backgroundSupported = supportsBackgroundProcessors();
  const spaceshipSupported = !isHost || backgroundSupported;
  const roomOptions = React.useMemo(() => ({
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    ...((isHost || backgroundSupported) && { videoCaptureDefaults: {
      resolution: { width: 1280, height: 720, frameRate: 24 },
      processor: backgroundSupported ? BackgroundProcessor({
        mode: 'virtual-background',
        imagePath: new URL(isHost
          ? '/assets/conference/sunrise-cockpit.webp'
          : '/assets/conference/earthside-solar.webp', window.location.origin).href,
      }) : {
        name: 'spaceship-unavailable',
        async init() { throw new Error('This browser cannot separate the host from the camera background.'); },
        async restart() { throw new Error('Spaceship camera unavailable.'); },
        async destroy() {},
      },
    } }),
  }), [isHost, backgroundSupported]);
  const [side, setSide] = useState<'call' | 'proposal' | 'chat' | 'guide'>('call');
  const [presentMode, setPresentMode] = useState<'off' | 'proposal'>('off');
  const [copied, setCopied] = useState(false);
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const [deviceNote, setDeviceNote] = useState<string | null>(null);
  const [voiceAdminId, setVoiceAdminId] = useState<string | null>(null);
  const [initialMicReady, setInitialMicReady] = useState(false);
  useEffect(() => lockPageScroll(), []);
  useEffect(() => {
    let alive = true;
    setVoiceAdminId(null);
    if (!isHost) return;
    void (async () => {
      const { supabase } = await import('../lib/supabase');
      if (!supabase) return;
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user || user.email?.toLowerCase() !== COCINA_VOICE_ACCOUNT) return;
      const profile = await supabase.from('hub_profiles').select('role').eq('id', user.id).maybeSingle();
      if (alive && !profile.error && profile.data?.role === 'admin') setVoiceAdminId(user.id);
    })().catch(() => {});
    return () => { alive = false; };
  }, [isHost]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteHref(join.invitePath));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this invite link', inviteHref(join.invitePath));
    }
  };

  const togglePresentation = () => {
    setSide('call');
    setPresentMode((mode) => mode === 'proposal' ? 'off' : 'proposal');
  };

  return (
    <div data-room-view={isHost ? 'host' : 'guest'} className="pg-conference pg-flight-room hub-canvas fixed inset-0 z-[85] flex h-dvh min-h-0 flex-col overflow-hidden font-[family:var(--sw-font-body)] text-hub-ink">
      <header className="pg-conference-header flex flex-wrap items-center justify-between gap-3">
        <div className="pg-flight-brands flex min-w-0 items-center gap-3">
          <BrandMark className="h-8 shrink-0" />
          <span className="pg-sunrun">sunrun</span>
        </div>
        {isHost && (
          <Button type="button" variant="ghost" className="min-h-11 px-3 text-[0.84rem]" onClick={() => void copy()}>
            <Copy className="h-4 w-4" aria-hidden="true" /> <span aria-live="polite">{copied ? 'Link copied' : 'Copy invite'}</span>
          </Button>
        )}
      </header>
      <nav className="pg-flight-rail" aria-label="Room tools">
        <SideTab current={side} id="proposal" onSelect={setSide}><FileText aria-hidden="true" />Proposal</SideTab>
        {isHost && <SideTab current={side} id="chat" onSelect={setSide}><MessageSquare aria-hidden="true" />Team chat</SideTab>}
        {isHost && customerId && <SideTab current={side} id="guide" onSelect={setSide}><Sparkles aria-hidden="true" />AI guide</SideTab>}
      </nav>
      <div className="pg-room-content flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="pg-call relative flex min-h-0 min-w-0 flex-1 flex-col" data-lk-theme="default">
          {connectionNote && (
            <div className="pg-device-notice">
              <p role="status">{connectionNote}</p>
              <button type="button" onClick={onLeave}>Exit room</button>
            </div>
          )}
          {deviceNote && <div className="pg-device-notice" role="status"><p>{deviceNote}</p><button type="button" aria-label="Dismiss device message" onClick={() => setDeviceNote(null)}><X size={18} /></button></div>}
          <div className="relative min-h-0 min-w-0 flex-1">
            <LiveKitRoom
              serverUrl={join.serverUrl}
              token={join.token}
              connect
              audio={false}
              options={roomOptions}
              video={false}
              onError={(error) => {
                const failure = MediaDeviceFailure.getFailure(error);
                if (failure && failure !== MediaDeviceFailure.Other) setDeviceNote(deviceFailureCopy(failure));
                else setConnectionNote(plainConnectionNote(error.message));
              }}
              onMediaDeviceFailure={(failure, kind) => setDeviceNote(deviceFailureCopy(failure, kind))}
              onDisconnected={(reason) => {
                if (reason === DisconnectReason.CLIENT_INITIATED) onLeave();
                else if (reason === DisconnectReason.ROOM_DELETED) setConnectionNote('The host ended this room.');
                else setConnectionNote('The video connection closed.');
              }}
              style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}
            >
              {
                !spaceshipSupported && <p role="status">Audio is available. Use a browser with hardware acceleration for the spaceship camera.</p>
              }
              <ConferenceChatAlert />
              <StartRoomDevices camera={startWithCamera && spaceshipSupported} onProblem={setDeviceNote} onMicReady={setInitialMicReady} />
              <div className="pg-call-status">
                <div className="pg-flight-title"><p>Conference room</p><h2>{join.customerName}</h2><RoomPresence /></div>
                <div className="pg-call-audio">
                  {voiceAdminId && <CocinaVoiceControl
                    key={voiceAdminId}
                    preferenceKey={`pg:cocina:auto:${voiceAdminId}`}
                    initialMicReady={initialMicReady}
                    onProblem={setDeviceNote}
                  />}
                  <RoomAudioSettings onProblem={setDeviceNote} />
                </div>
              </div>
              {presentMode === 'proposal' && join.proposalUrl && (
                <ProposalPresentationStage
                  proposalUrl={join.proposalUrl}
                  customerName={join.customerName}
                  onExit={() => setPresentMode('off')}
                />
              )}
              {isHost && customerId ? (
                <HostConference customerId={customerId} invitePath={join.invitePath} onEnd={onLeave} />
              ) : isHost ? <VideoConference /> : <GuestConference />}
            </LiveKitRoom>
          </div>
        </div>
          {isHost && customerId && <div className="pg-conference-queue max-h-[28dvh] shrink-0 overflow-y-auto empty:hidden"><WaitingList customerId={customerId} invitePath={join.invitePath} /></div>}
        <aside aria-label="Room tools panel" hidden={side === 'call'} className="pg-conference-sidebar pg-flight-drawer">
          <header className="pg-flight-panel-heading"><strong>{side === 'proposal' ? 'Proposal' : side === 'guide' ? 'AI guide' : 'Team chat'}</strong><button type="button" aria-label="Close panel" onClick={() => setSide('call')}><X size={20} /></button></header>
          <div className={`min-h-0 flex-1 flex-col overflow-y-auto ${side === 'chat' || side === 'guide' ? 'hidden' : 'flex'} ${side === 'call' ? 'max-lg:hidden' : ''}`}>
            {join.proposalUrl ? (
              <div className="pg-proposal-card">
                <FileText className="h-5 w-5 text-hub-link" aria-hidden="true" />
                <h3>Solar proposal</h3>
                <p>{isHost ? 'Preview the proposal here. To show it to the client, open it in a new tab and use Share screen.' : 'Open your solar proposal in a new tab to review the details.'}</p>
                <div className="pg-proposal-actions">
                  {isHost && (
                    <Button type="button" variant="primary" onClick={togglePresentation}>
                      {presentMode === 'proposal' ? 'Back to call' : 'Preview on stage'}
                    </Button>
                  )}
                  <a className="pg-proposal-link" href={join.proposalUrl} target="_blank" rel="noopener noreferrer">
                    Open proposal <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="m-3 rounded-xl border border-hub-line bg-hub-surface p-4">
                <FileText className="mb-3 h-5 w-5 text-hub-link" aria-hidden="true" />
                <h3 className="m-0 text-sm font-bold">No proposal linked yet</h3>
                <p className="mb-0 mt-2 text-sm leading-relaxed text-hub-soft">Your host can share their screen to review the proposal. Signing happens in Sunrun’s packet.</p>
              </div>
            )}
            {isHost && customerId && (
              <EsiIdUsageLookup key={`smt:${customerId}`} customerId={customerId} compact />
            )}
          </div>
          {isHost && customerId && (
            <div className={`min-h-0 flex-1 overflow-y-auto ${side === 'guide' ? '' : 'hidden'}`}>
              <ConferenceGuide key={customerId} customerId={customerId} />
            </div>
          )}
          {isHost && (
            <div className={`min-h-0 flex-1 flex-col lg:min-h-0 ${side === 'chat' ? 'flex' : 'hidden'}`}>
              <p className="m-0 border-b border-hub-line px-3 py-2 text-[0.78rem] text-hub-soft">Team chat is visible to staff only. Use the call toolbar to chat with everyone.</p>
              <Suspense fallback={<div className="p-6 text-center"><Spinner /></div>}>
                <HostChat />
              </Suspense>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function HostConference({ customerId, invitePath, onEnd }: {
  customerId: string;
  invitePath: string;
  onEnd: () => void;
}) {
  const [controlBar, setControlBar] = useState<Element | null>(null);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const attachControlBar = React.useCallback((element: HTMLDivElement | null) => {
    // Keep LiveKit's built-in media, chat, and Leave controls in the same toolbar.
    setControlBar(element?.querySelector('.lk-control-bar') ?? null);
  }, []);

  async function endRoom() {
    setEnding(true);
    setError(null);
    try {
      await conferenceApi.end(customerId, invitePath);
      dialog.current?.close();
      onEnd();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not end this room. Try again.');
      setEnding(false);
    }
  }

  return (
    <>
      <div className="contents" ref={attachControlBar}><VideoConference /></div>
      {controlBar && createPortal(
        <button
          type="button"
          className="lk-button pg-end-room-button"
          onClick={() => {
            setError(null);
            dialog.current?.showModal();
          }}
        >
          End room
        </button>,
        controlBar,
      )}
      <dialog
        ref={dialog}
        aria-labelledby="pg-end-room-title"
        aria-describedby="pg-end-room-description"
        className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-hub-line bg-hub-surface p-5 text-hub-ink backdrop:bg-black/60"
        onCancel={(event) => { if (ending) event.preventDefault(); }}
      >
        <h2 id="pg-end-room-title" className="m-0 text-lg font-bold">End room?</h2>
        <p id="pg-end-room-description" className="my-3 text-sm text-hub-soft">This ends the call for everyone and closes the invite.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" autoFocus disabled={ending} onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button type="button" variant="danger" disabled={ending} onClick={() => void endRoom()}>
            {ending ? 'Ending room…' : 'Confirm end room'}
          </Button>
        </div>
      </dialog>
    </>
  );
}

function deviceFailureCopy(failure?: MediaDeviceFailure, kind?: MediaDeviceKind): string {
  const device = kind === 'audioinput' ? 'Microphone' : kind === 'videoinput' ? 'Camera' : 'Camera or microphone';
  if (failure === MediaDeviceFailure.PermissionDenied) return `${device} access is blocked. Open the site controls beside your browser’s address, allow the device, then use its button in the call bar. Also check your computer or phone’s privacy settings. You can stay in the room with the device off.`;
  if (failure === MediaDeviceFailure.NotFound) return `${device} was not found. Connect a device or choose another in the call bar. You can stay in the room.`;
  if (failure === MediaDeviceFailure.DeviceInUse) return `${device} could not start. Close other apps using it, then try its button in the call bar.`;
  return `${device} could not start. Check the device and browser permissions, then try its button in the call bar.`;
}

function StartRoomDevices({ camera, onProblem, onMicReady }: {
  camera: boolean;
  onProblem: (message: string) => void;
  onMicReady: (ready: boolean) => void;
}) {
  const room = useRoomContext();
  const connection = useConnectionState();
  const started = useRef(false);
  useEffect(() => {
    if (connection !== 'connected' || started.current) return;
    started.current = true;
    void room.localParticipant.setMicrophoneEnabled(true).then(() => onMicReady(true)).catch((error: Error) => {
      onProblem(deviceFailureCopy(MediaDeviceFailure.getFailure(error), 'audioinput'));
    });
    if (camera) void room.localParticipant.setCameraEnabled(true).catch((error: Error) => onProblem(deviceFailureCopy(MediaDeviceFailure.getFailure(error), 'videoinput')));
  }, [room, connection, camera, onProblem, onMicReady]);
  return null;
}

function RoomPresence() {
  const participants = useParticipants();
  const connection = useConnectionState();
  return <div className="pg-presence" role="status"><span className="pg-connection" data-connected={connection === ConnectionState.Connected}>{connection} · {participants.length} in room</span></div>;
}

function CocinaVoiceControl({ preferenceKey, initialMicReady, onProblem }: {
  preferenceKey: string;
  initialMicReady: boolean;
  onProblem: (message: string) => void;
}) {
  const room = useRoomContext();
  const connection = useConnectionState();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [previousInput, setPreviousInput] = useState<{ id: string; enabled: boolean } | null>(null);

  const monitor = useRef<HTMLAudioElement>(null);
  const [listening, setListening] = useState(false);
  const [headsets, setHeadsets] = useState<MediaDeviceInfo[]>([]);
  const [headset, setHeadset] = useState('');

  const stopListening = () => {
    if (monitor.current) {
      monitor.current.pause();
      monitor.current.srcObject = null;
    }
    setListening(false);
  };

  const listen = async () => {
    const player = monitor.current;
    const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const source = pub?.track?.mediaStreamTrack;
    if (!player || !source || !/^CABLE Output(?:\s|$)/i.test(source.label) || pub?.isMuted || source.readyState !== 'live') {
      setStatus(`Connect ${agent.app} and unmute the room microphone first.`);
      return;
    }
    try {
      if (!headset || typeof player.setSinkId !== 'function') throw new Error(`Choose your headphones, or enable “${agent.monitorOption}” in the desktop app.`);
      await player.setSinkId(headset);
      player.srcObject = new MediaStream([source]);
      await player.play();
      setListening(true);
      setStatus(`Headphone playback is on. Play a phrase in ${agent.app}.`);
    } catch (error) {
      stopListening();
      setStatus(error instanceof Error ? error.message : 'Headphone playback could not start.');
    }
  };

  useEffect(() => {
    if (!listening) return;
    const player = monitor.current;
    const stream = player?.srcObject as MediaStream | null;
    const source = stream?.getAudioTracks()[0];
    const timer = window.setInterval(() => {
      const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
      if (!source || source.readyState !== 'live' || pub?.isMuted || pub?.track?.mediaStreamTrack !== source) stopListening();
    }, 500);
    return () => { window.clearInterval(timer); if (player) { player.pause(); player.srcObject = null; } };
  }, [room, listening]);

  const [autoConnect, setAutoConnect] = useState(() => {
    try { return localStorage.getItem(preferenceKey) === 'true'; }
    catch { return false; }
  });
  const autoAttempted = useRef(false);
  const agentKey = `${preferenceKey}:agent`;
  const [agentId, setAgentId] = useState<VoiceAgentId>(() => {
    try { return localStorage.getItem(agentKey) === 'rory' ? 'rory' : 'emilia'; }
    catch { return 'emilia'; }
  });
  const agent = VOICE_AGENTS[agentId];
  const chooseAgent = (id: VoiceAgentId) => {
    setAgentId(id);
    setStatus(null);
    try { localStorage.setItem(agentKey, id); } catch { /* choice still applies for this visit */ }
  };

  const setInput = async (id: string, enabled: boolean, voice: boolean) => {
    const options = {
      deviceId: { exact: id },
      echoCancellation: !voice,
      noiseSuppression: !voice,
      autoGainControl: !voice,
    };
    if (!enabled) await room.localParticipant.setMicrophoneEnabled(false);
    if (!(await room.switchActiveDevice('audioinput', id, true))) {
      throw new Error('The microphone could not switch. Check that the device is still connected.');
    }
    const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (track instanceof LocalAudioTrack) await track.restartTrack(options);
    if (enabled) await room.localParticipant.setMicrophoneEnabled(true, options);
  };

  const connect = async (automatic = false) => {
    let restore: typeof previousInput = null;
    setBusy(true);
    setStatus(null);
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      if (!automatic && !devices.some((device) => device.kind === 'audioinput' && device.label)) {
        const permission = await navigator.mediaDevices.getUserMedia({ audio: true });
        permission.getTracks().forEach((track) => track.stop());
        devices = await navigator.mediaDevices.enumerateDevices();
      }
      const cable = devices.find((device) => device.kind === 'audioinput' && /^CABLE Output(?:\s|$)/i.test(device.label));
      if (!cable) throw new Error('CABLE Output is unavailable. Enable VB-CABLE in Windows Sound.');
      const outputs = devices.filter(device => device.kind === 'audiooutput' && device.label
        && !['default', 'communications'].includes(device.deviceId) && !/cable|voicemeeter/i.test(device.label));
      setHeadsets(outputs);
      setHeadset(outputs.find(device => /headphone|headset/i.test(device.label))?.deviceId || '');
      restore = {
        id: room.getActiveDevice('audioinput') || 'default',
        enabled: room.localParticipant.isMicrophoneEnabled,
      };
      setPreviousInput(restore);
      await setInput(cable.deviceId, !automatic || restore.enabled, true);
      setStatus(`CABLE Output is selected. Play a test phrase in ${agent.app} and confirm someone in the room can hear it.`);
    } catch (error) {
      if (restore) {
        try {
          await setInput(restore.id, restore.enabled, false);
          setPreviousInput(null);
        } catch {
          const message = `${agent.app} could not connect. Use Restore previous microphone or choose a device under Audio devices.`;
          setStatus(message);
          if (automatic) onProblem(message);
          return;
        }
      }
      const failure = MediaDeviceFailure.getFailure(error);
      const message = failure && failure !== MediaDeviceFailure.Other
        ? deviceFailureCopy(failure, 'audioinput')
        : error instanceof Error ? error.message : `Could not connect ${agent.app}.`;
      setStatus(message);
      if (automatic) onProblem(`${agent.app} auto-connect: ${message}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!autoConnect || autoAttempted.current || !initialMicReady || connection !== ConnectionState.Connected || busy || previousInput) return;
    autoAttempted.current = true;
    void connect(true);
  });

  const restore = async () => {
    if (!previousInput) return;
    stopListening();
    setBusy(true);
    setStatus(null);
    try {
      await setInput(previousInput.id, previousInput.enabled, false);
      setPreviousInput(null);
      setStatus('Previous microphone restored.');
    } catch {
      setStatus('Could not restore the previous microphone. Choose an available microphone under Audio devices.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details name="conference-audio" className="pg-audio-settings pg-cocina-control">
      <summary>AI voice · {agent.name}</summary>
      <div>
        <fieldset className="pg-voice-agents">
          <legend>Who speaks</legend>
          {(Object.keys(VOICE_AGENTS) as VoiceAgentId[]).map((id) => (
            <label key={id} className="pg-voice-agent">
              <input type="radio" name="pg-voice-agent" value={id} checked={agentId === id} disabled={busy} onChange={() => chooseAgent(id)} />
              <span>{VOICE_AGENTS[id].name}</span>
            </label>
          ))}
        </fieldset>
        <p>Open the {agent.app} desktop app ({agent.launcher}) and select <strong>CABLE Input</strong> as its output. Use headphones for the meeting.</p>
        <button
          type="button"
          className="lk-button"
          disabled={busy || connection !== ConnectionState.Connected}
          onClick={() => void (previousInput ? restore() : connect())}
        >
          {busy ? 'Switching audio…' : previousInput ? 'Restore previous microphone' : `Send ${agent.name}'s voice to the room`}
        </button>
        <audio ref={monitor} />
        {previousInput && (
          <div>
            <p>To hear {agent.name} yourself, choose the headphones you are wearing. Use one headphone monitor at a time.</p>
            <select value={headset} aria-label={`Headphones for ${agent.name}`} onChange={event => { stopListening(); setHeadset(event.target.value); }}>
              <option value="">Choose headphones</option>
              {headsets.map(device => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
            </select>
            <button type="button" className="lk-button" disabled={busy || !headset} aria-pressed={listening}
              onClick={() => listening ? stopListening() : void listen()}>
              {listening ? 'Stop headphone playback' : `Hear ${agent.name} on headphones`}
            </button>
            {!headsets.length && <p>In the {agent.app} desktop app, turn on “{agent.monitorOption}”.</p>}
          </div>
        )}
        <label className="pg-cocina-auto">
          <input type="checkbox" checked={autoConnect} onChange={(event) => {
            const enabled = event.currentTarget.checked;
            try {
              localStorage.setItem(preferenceKey, String(enabled));
              setAutoConnect(enabled);
            } catch {
              setStatus('This browser could not save the auto-connect preference.');
            }
          }} />
          Automatically route the AI voice in this browser
        </label>
        <p>This switches your room microphone. To use automated replies, select <strong>Answer conference questions</strong> in {agent.app} and share this meeting tab with tab audio.</p>
        {connection !== ConnectionState.Connected && <p>Join the call to switch audio.</p>}
        {status && <p role="status">{status}</p>}
      </div>
    </details>
  );
}

function RoomAudioSettings({ onProblem }: { onProblem: (message: string) => void }) {
  return (
    <details name="conference-audio" className="pg-audio-settings">
      <summary>Audio devices</summary>
      <div>
        <span>Microphone</span>
        <MediaDeviceSelect kind="audioinput" aria-label="Microphone devices" onDeviceSelectError={(error) => onProblem(deviceFailureCopy(MediaDeviceFailure.getFailure(error), 'audioinput'))} />
        <span>Speaker</span>
        <MediaDeviceSelect kind="audiooutput" aria-label="Speaker devices" onDeviceSelectError={(error) => onProblem(`Speaker could not switch: ${error.message}`)} />
        <p>Speaker selection depends on your browser. Otherwise use your system sound settings.</p>
      </div>
    </details>
  );
}

function ProposalPresentationStage({
  proposalUrl,
  customerName,
  onExit,
}: {
  proposalUrl: string;
  customerName: string;
  onExit: () => void;
}) {
  const [previewFailed, setPreviewFailed] = useState(false);
  return (
    <section className="pg-presentation-stage" aria-label="Proposal presentation stage">
      <div className="pg-presentation-header flex items-center justify-between gap-3 border-b border-[#33566b] bg-[#0c2231] px-4 py-2 text-hub-ink">
        <div className="flex items-center gap-2">
          <strong className="text-sm font-bold text-white">Proposal preview</strong>
          <span className="hidden text-xs text-[#a0c2d6] sm:inline">· {customerName}</span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={proposalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-[#33566b] bg-[#122c3e] px-2.5 py-1 text-xs font-semibold text-[#ecfaff] hover:bg-[#183950]"
          >
            <span>Open in tab</span>
            <span aria-hidden="true">↗</span>
          </a>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 rounded-lg border border-[#33566b] bg-[#122c3e] px-2.5 py-1 text-xs font-semibold text-[#ecfaff] hover:bg-[#183950]"
          >
            <X className="h-3.5 w-3.5" />
            <span>Exit presentation</span>
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {previewFailed ? (
          <div className="pg-proposal-card" role="status">
            <h3>Proposal preview unavailable</h3>
            <p>Use Open in tab to review the proposal separately.</p>
          </div>
        ) : (
          <iframe
            title={`Solar proposal for ${customerName}`}
            src={proposalUrl}
            className="h-full w-full border-0 bg-white"
            onLoad={(event) => {
              const iframe = event.currentTarget;
              const frameWindow = iframe.contentWindow;
              if (!frameWindow) return;
              try {
                // Cross-origin proposal URLs cannot be inspected. Only apply the
                // content-type heuristic to same-origin documents so a successful
                // cross-origin load is not wrongly marked as failed.
                const sameOrigin =
                  frameWindow.location.origin === window.location.origin;
                if (sameOrigin) {
                  const doc = iframe.contentDocument || frameWindow.document;
                  if (doc && doc.contentType !== 'text/html') {
                    setPreviewFailed(true);
                  }
                }
              } catch {
                // Cross-origin: cannot inspect content, assume preview is usable
              }
            }}
          />
        )}
        <PresentationPip />
      </div>
    </section>
  );
}

function PresentationPip() {
  const tracks = useTracks([Track.Source.Camera]);
  const active = tracks.filter((t) => t.publication.isSubscribed && !t.publication.isMuted);
  if (active.length === 0) return null;
  return (
    <div className="pg-presentation-pip absolute bottom-3 right-3 z-30 flex max-w-[320px] flex-col gap-1.5 rounded-xl border border-[#33566b] bg-[#0b202fe6] p-2 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-[#a0c2d6]">
        <span>Live Video</span>
        <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
      </div>
      <div className="flex gap-2 overflow-x-auto">
        {active.slice(0, 3).map((track) => (
          <div key={track.publication.trackSid} className="h-20 w-28 shrink-0 overflow-hidden rounded-lg bg-black border border-[#33566b]/60">
            <VideoTrack trackRef={track} className="h-full w-full object-cover" />
          </div>
        ))}
      </div>
    </div>
  );
}

function GuestConference() {
  const connection = useConnectionState();
  const participants = useRemoteParticipants();
  const tracks = useTracks([Track.Source.Camera, Track.Source.ScreenShare]);
  const host = participants.find(participant => participant.identity.startsWith('host-'));
  const camera = tracks.find(track => track.participant === host && track.source === Track.Source.Camera && track.publication.isSubscribed && !track.publication.isMuted);
  const sharing = tracks.some(track => track.source === Track.Source.ScreenShare && !track.publication.isMuted);
  const [gallery, setGallery] = useState(false);
  const showStage = connection === ConnectionState.Connected && !sharing && !gallery;
  return <>
    {!sharing && <button type="button" className="pg-view-switch" onClick={() => setGallery(value => !value)}>{gallery ? 'Show host stage' : 'Show participants'}</button>}
    {showStage && <section className="pg-host-stage" aria-label="Host stage">
      <div className="pg-host-scene" data-waiting={!host}>
        {camera && <div className="pg-projection"><VideoTrack trackRef={camera} /></div>}
        <p role="status">{host ? camera ? host.name || 'Host' : (host.name || 'Host') + ' · Camera off or connecting' : 'Waiting for host'}</p>
      </div>
    </section>}
    <VideoConference />
  </>;
}

function plainConnectionNote(message: string): string {
  if (/permission denied|notallowederror/i.test(message)) return 'Device access was denied. Allow microphone access in this site’s browser permissions, then enable the microphone in the call bar.'
  if (/authorization|token|401/i.test(message)) return 'The room could not verify this join. Ask Horace or Rory to let you in again.'
  if (/signal|websocket|network|fetch/i.test(message)) return 'Could not reach the video service. Check your connection, then try again.'
  return message
}

function SideTab({ current, id, onSelect, children }: { current: string; id: 'call' | 'proposal' | 'chat' | 'guide'; onSelect: (id: 'call' | 'proposal' | 'chat' | 'guide') => void; children: React.ReactNode }) {
  const on = current === id;
  return (
    <button type="button" aria-pressed={on} onClick={() => onSelect(on ? 'call' : id)} className="min-h-11 flex-1 rounded-lg px-2 text-[0.84rem] font-bold">
      {children}
    </button>
  );
}

function HostChat() {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { supabase } = await import('../lib/supabase');
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      const id = data.session?.user.id;
      if (!id) return;
      const row = await supabase.from('hub_profiles').select('id, email, full_name, role').eq('id', id).maybeSingle();
      if (alive && row.data) setProfile(row.data as Profile);
    })();
    return () => { alive = false; };
  }, []);
  if (!profile) return <div className="p-6 text-center"><Spinner /></div>;
  return <ChatTab profile={profile} />;
}

function WaitingList({ customerId, invitePath }: { customerId: string; invitePath: string }) {
  const [guests, setGuests] = useState<WaitingGuest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    conferenceApi.queue(customerId, invitePath).then((result) => { setGuests(result.guests); setError(null); }).catch((reason: Error) => setError(reason.message));
  };
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, [customerId, invitePath]);
  if (!guests.length && !error) return null;
  return (
    <div className="border-b border-hub-line p-3">
      <p className="m-0 text-[0.78rem] font-bold uppercase tracking-wide text-hub-soft">Waiting to come in</p>
      {error && <p className="m-0 mt-1 text-[0.82rem] text-hub-danger">{error}</p>}
      <ul className="m-0 mt-2 grid list-none gap-2 p-0">
        {guests.map((guest) => (
          <li key={guest.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block truncate text-[0.9rem] font-semibold">{guest.name}</span>
              <span className="block text-[0.75rem] text-hub-soft">{guest.camera === false ? 'No video' : 'Camera on'}</span>
            </span>
            <span className="flex gap-1">
              <Button type="button" variant="accent" className="min-h-11 px-3 text-[0.8rem]" onClick={() => void conferenceApi.admit(customerId, guest.id, invitePath).then(load).catch((reason: Error) => setError(reason.message))}>Let in</Button>
              <Button type="button" variant="ghost" className="min-h-11 px-3 text-[0.8rem]" onClick={() => void conferenceApi.decline(customerId, guest.id, invitePath).then(load).catch((reason: Error) => setError(reason.message))}>Not now</Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConferenceSheet({
  customerId,
  customerName,
  sample,
  initialInvitePath = null,
  initialJoin = null,
  onClose,
}: {
  customerId: string;
  customerName: string;
  sample: boolean;
  initialInvitePath?: string | null;
  initialJoin?: JoinInfo | null;
  onClose: () => void;
}) {
  const [configured, setConfigured] = useState<boolean | null>(sample ? false : null);
  const [problem, setProblem] = useState<ConferenceProblem | null>(null);
  const [invitePath, setInvitePath] = useState<string | null>(initialInvitePath);
  const [join, setJoin] = useState<JoinInfo | null>(initialJoin);
  const [wrapUp, setWrapUp] = useState(false);
  const [hostCamera, setHostCamera] = useState(initialJoin === null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => lockPageScroll(), []);

  useEffect(() => {
    if (sample || initialJoin) return;
    conferenceApi.status().then((result) => {
      setConfigured(result.configured);
      setProblem(classifyConferenceProblem(result));
      setError(result.error || null);
    }).catch((reason: Error) => {
      setConfigured(false);
      setProblem(classifyConferenceProblem({ configured: false, error: reason.message }));
      setError(reason.message);
    });
  }, [sample, initialJoin]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const room = await conferenceApi.start(customerId);
      setInvitePath(room.invitePath);
    } catch (reason) {
      setError(reason instanceof ConferenceError ? reason.message : 'Could not start the room.');
    } finally {
      setBusy(false);
    }
  };

  const host = async () => {
    if (!invitePath) return;
    setBusy(true);
    setError(null);
    try {
      setJoin(await conferenceApi.host(customerId, invitePath));
    } catch (reason) {
      setError(reason instanceof ConferenceError ? reason.message : 'Could not join the room.');
    } finally {
      setBusy(false);
    }
  };

  if (wrapUp) return <CallWrapUp customerId={customerId} name={customerName} onClose={onClose} />;
  if (join) return <ConferenceCall join={join} isHost customerId={customerId} startWithCamera={hostCamera} onLeave={() => { setJoin(null); setWrapUp(true); }} />;

  return (
    <div className="pg-room-overlay fixed inset-0 z-[85] flex items-end justify-center bg-hub-scrim sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="conference-title" onClick={(event) => event.stopPropagation()} className="pg-conference pg-room-sheet hub-canvas w-full max-w-lg rounded-t-3xl border border-hub-line p-5 font-[family:var(--sw-font-body)] text-hub-ink sm:rounded-3xl sm:p-6">
        <BrandMark className="mb-4 h-8" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="m-0 text-[0.72rem] font-bold uppercase tracking-[0.16em] text-hub-accent-ink">Conference room</p>
            <h2 id="conference-title" className="m-0 mt-1 text-2xl font-bold tracking-tight">{customerName}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-hub-line">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="m-0 mt-3 text-[0.92rem] leading-relaxed text-hub-soft">
          Rory, Horace, and the customer join the same video call. Horace can share his screen to walk through the contract. The customer waits until you let them in.
        </p>
        {sample && (
          <div className="mt-4"><Notice tone="info" title="Sample desk">Sign in to start a real room from this customer. Nothing here places a call.</Notice></div>
        )}
        {!sample && configured === null && <div className="mt-4"><Spinner /></div>}
        {!sample && configured === false && problem && (
          <div className="mt-4">
            <Notice tone="warn" title={conferenceProblemCopy(problem, error).title}>{conferenceProblemCopy(problem, error).body}</Notice>
          </div>
        )}
        {!sample && configured && (
          <div className="mt-4 grid gap-3">
            {error && <Notice tone="error">{error}</Notice>}
            {!invitePath ? (
              <Button type="button" variant="accent" disabled={busy} onClick={() => void start()}>
                {busy ? <Spinner className="h-4 w-4" /> : <Video className="h-4 w-4" />} Start room
              </Button>
            ) : (
              <>
                <p className="m-0 break-all rounded-xl bg-hub-muted px-3 py-2 text-[0.84rem]">{inviteHref(invitePath)}</p>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-hub-line bg-hub-muted px-3">
                  <input type="checkbox" checked={hostCamera} onChange={(event) => setHostCamera(event.target.checked)} className="h-4 w-4 accent-[#ffcf75]" />
                  <span className="text-[0.9rem] font-semibold">Start with my camera on</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" onClick={() => void navigator.clipboard.writeText(inviteHref(invitePath)).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); })}>
                    <Copy className="h-4 w-4" /> {copied ? 'Copied' : 'Copy invite link'}
                  </Button>
                  <Button type="button" variant="accent" disabled={busy} onClick={() => void host()}>
                    {busy ? <Spinner className="h-4 w-4" /> : <Video className="h-4 w-4" />} Join as host
                  </Button>
                </div>
                <WaitingList customerId={customerId} invitePath={invitePath} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
