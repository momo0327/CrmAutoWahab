import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { INotification, TelnyxRTC } from "@telnyx/webrtc";
import type Call from "@telnyx/webrtc/lib/src/Modules/Verto/webrtc/Call";
import { getTelnyxCredentialsFn } from "@/lib/telnyx.functions";
import { setCallOutcomeFn } from "@/lib/calls.functions";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type CallState = "idle" | "dialing" | "ringing" | "in-call" | "ended";
export type SipStatus = "disconnected" | "connecting" | "registered" | "failed";

export interface ActiveCall {
  number: string;
  contactName?: string;
  companyId?: string;
  startedAt: number;
  direction: "outbound" | "inbound";
}

type CallTarget = { number: string; contactName?: string; companyId?: string };

/** Everything that belongs to one call, so a late event from an old call cannot affect the next one. */
type CallSession = {
  target: CallTarget;
  call: Call | null;
  answeredAt: number | null;
  /** Resolves to the id of the call log row once it is saved. */
  log: Promise<string | null> | null;
  ended: boolean;
};

// Shorter "answered" calls are almost always voicemail.
const VOICEMAIL_THRESHOLD_MS = 8000;

async function logCall({ number, companyId }: CallTarget) {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) return null;
  const { data, error } = await supabase
    .from("call_logs")
    .insert({
      company_id: companyId ?? null,
      user_id: auth.session.user.id,
      note: `Outbound call to ${number}`,
      status: "ongoing",
      to_number: number,
      direction: "outbound",
    })
    .select("id")
    .single();
  if (error) throw error;
  if (companyId) {
    await supabase.from("companies").update({ last_contact: new Date().toISOString() }).eq("id", companyId);
  }
  return data.id;
}

async function saveCallNotes({ number, companyId }: CallTarget, text: string) {
  if (!companyId || !text) return;
  const { data, error } = await supabase.from("companies").select("notes").eq("id", companyId).single();
  if (error) throw error;
  const block = `[${new Date().toLocaleString("sv-SE")} — Call ${number}]\n${text}`;
  const { error: saveError } = await supabase
    .from("companies")
    .update({ notes: data.notes ? `${data.notes}\n\n${block}` : block })
    .eq("id", companyId);
  if (saveError) throw saveError;
}

interface SoftphoneCtx {
  state: CallState;
  call: ActiveCall | null;
  open: boolean;
  muted: boolean;
  durationSec: number;
  sipStatus: SipStatus;
  sipError: string | null;
  outcome: "answered" | "no-answer" | null;
  startCall: (opts: CallTarget) => void;
  hangup: () => void;
  toggleMute: () => void;
  sendDtmf: (digit: string) => void;
  setOpen: (v: boolean) => void;
  notes: string;
  setNotes: (v: string) => void;
}

const Ctx = createContext<SoftphoneCtx | null>(null);
export const SoftphoneContext = Ctx;

export function useSoftphone() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSoftphone must be inside <SoftphoneProvider>");
  return v;
}

function normalizeE164(num: string) {
  const cleaned = num.replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("00")) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith("0")) return `+46${cleaned.slice(1)}`;
  return `+${cleaned}`;
}

export function SoftphoneProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CallState>("idle");
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [notes, setNotesState] = useState("");
  const [sipStatus, setSipStatus] = useState<SipStatus>("disconnected");
  const [sipError, setSipError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<"answered" | "no-answer" | null>(null);

  const saveOutcome = useServerFn(setCallOutcomeFn);
  const fetchCreds = useServerFn(getTelnyxCredentialsFn);

  const clientRef = useRef<TelnyxRTC | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tickRef = useRef<number | null>(null);
  const sessionRef = useRef<CallSession | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const notesRef = useRef("");

  const setNotes = useCallback((value: string) => {
    notesRef.current = value;
    setNotesState(value);
  }, []);

  const stopTick = useCallback(() => {
    if (tickRef.current) { window.clearInterval(tickRef.current); tickRef.current = null; }
  }, []);

  const startTick = useCallback(() => {
    stopTick();
    setDurationSec(0);
    tickRef.current = window.setInterval(() => setDurationSec((d) => d + 1), 1000);
  }, [stopTick]);

  /** Saves the call notes and clears the panel. */
  const resetCall = useCallback(() => {
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      saveCallNotes(session.target, notesRef.current.trim()).catch((e) => {
        console.error("[telnyx] could not save call notes", e);
        toast.error("The call notes could not be saved");
      });
    }
    setNotes("");
    setState("idle");
    setCall(null);
  }, [setNotes]);

  /** Runs once per call, whichever side hangs up. */
  const finishCall = useCallback((session: CallSession) => {
    if (session.ended) return;
    session.ended = true;
    stopTick();
    if (audioRef.current) audioRef.current.srcObject = null;

    const talkMs = session.answeredAt ? Date.now() - session.answeredAt : 0;
    const result = talkMs >= VOICEMAIL_THRESHOLD_MS ? "answered" : "no-answer";
    setOutcome(result);
    setState("ended");
    void (async () => {
      const logId = await session.log;
      if (!logId) return;
      const res = await saveOutcome({ data: { logId, outcome: result, duration: Math.round(talkMs / 1000) } });
      if (!res.ok) throw new Error(res.error);
    })().catch((e) => console.error("[telnyx] could not save the call result", e));
    // Leave the result on screen for a moment, and time to finish typing notes.
    resetTimerRef.current = window.setTimeout(resetCall, 1500);
  }, [resetCall, saveOutcome, stopTick]);

  useEffect(() => {
    const a = document.createElement("audio");
    a.autoplay = true;
    a.style.display = "none";
    document.body.appendChild(a);
    audioRef.current = a;
    return () => { a.remove(); audioRef.current = null; };
  }, []);

  // Init Telnyx on mount
  useEffect(() => {
    let cancelled = false;
    let client: TelnyxRTC | null = null;

    (async () => {
      setSipStatus("connecting");
      try {
        // The phone library only works in the browser, so it is loaded here and never on the server.
        const [creds, telnyx] = await Promise.all([fetchCreds(), import("@telnyx/webrtc")]);
        if (cancelled) return;
        if (!creds.ok) { setSipStatus("failed"); setSipError(creds.error); return; }

        client = new telnyx.TelnyxRTC({
          login: creds.username,
          password: creds.password,
        });

        clientRef.current = client;

        client.on("telnyx.ready", () => {
          if (cancelled) return;
          setSipStatus("registered");
          setSipError(null);
        });

        client.on("telnyx.error", (err: any) => {
          if (cancelled) return;
          console.error("[telnyx] error", err);
          setSipStatus("failed");
          setSipError(err?.message ?? "Telnyx error");
        });

        client.on("telnyx.socket.close", () => {
          if (cancelled) return;
          setSipStatus("disconnected");
        });

        client.on("telnyx.notification", (notification: INotification) => {
          if (cancelled) return;
          const telCall = notification.call;
          const session = sessionRef.current;
          if (notification.type !== "callUpdate" || !telCall || !session) return;
          if (session.call && session.call.id !== telCall.id) return;

          const callState = telCall.state;
          if (callState === "hangup" || callState === "destroy") {
            finishCall(session);
          } else if (session.ended) {
            return;
          } else if (callState === "ringing" || callState === "trying") {
            setState("ringing");
          } else if (callState === "active" && !session.answeredAt) {
            session.answeredAt = Date.now();
            session.log = logCall(session.target).catch((e) => {
              console.error("[telnyx] could not log the call", e);
              return null;
            });
            if (audioRef.current) {
              audioRef.current.srcObject = telCall.remoteStream ?? null;
              audioRef.current.play().catch(() => { /* the browser blocked autoplay */ });
            }
            setState("in-call");
            setCall((c) => (c ? { ...c, startedAt: Date.now() } : c));
            startTick();
          }
        });

        await client.connect();
      } catch (e) {
        if (cancelled) return;
        console.error("[telnyx] init failed", e);
        setSipStatus("failed");
        setSipError(e instanceof Error ? e.message : String(e));
      }
    })();

    return () => {
      cancelled = true;
      try { client?.disconnect(); } catch { /* already disconnected */ }
      clientRef.current = null;
      stopTick();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCall: SoftphoneCtx["startCall"] = useCallback((opts) => {
    const client = clientRef.current;
    if (!client || sipStatus !== "registered") {
      setOpen(true);
      setSipError(sipStatus === "connecting" ? "Still connecting, please wait…" : "Softphone not connected");
      return;
    }

    if (sessionRef.current && !sessionRef.current.ended) {
      setOpen(true);
      toast.error("Hang up the current call first");
      return;
    }
    if (sessionRef.current) resetCall();

    const session: CallSession = { target: opts, call: null, answeredAt: null, log: null, ended: false };
    sessionRef.current = session;
    setSipError(null);
    setMuted(false);
    setDurationSec(0);
    setOpen(true);
    setOutcome(null);
    setState("dialing");
    setCall({ ...opts, startedAt: Date.now(), direction: "outbound" });

    try {
      session.call = client.newCall({ destinationNumber: normalizeE164(opts.number), audio: true, video: false });
    } catch (err) {
      console.error("[telnyx] newCall failed", err);
      setSipError(err instanceof Error ? err.message : String(err));
      finishCall(session);
    }
  }, [sipStatus, resetCall, finishCall]);

  const hangup = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    try { session.call?.hangup(); } catch (e) { console.error("[telnyx] hangup error", e); }
    finishCall(session);
  }, [finishCall]);

  const toggleMute = useCallback(() => {
    const active = sessionRef.current?.call;
    if (!active) return;
    if (muted) active.unmuteAudio();
    else active.muteAudio();
    setMuted(!muted);
  }, [muted]);

  const sendDtmf = useCallback((digit: string) => {
    sessionRef.current?.call?.dtmf(digit);
  }, []);

  return (
    <Ctx.Provider value={{ state, call, open, muted, durationSec, sipStatus, sipError, outcome, startCall, hangup, toggleMute, sendDtmf, setOpen, notes, setNotes }}>
      {children}
    </Ctx.Provider>
  );
}
