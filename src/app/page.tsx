"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatLot, formatMoney, formatPoints, formatPrice, signedMoney } from "@/lib/format";
import { approachingBreakout, breakoutGap, marketStatus } from "@/lib/strategy";
import type { AccountBundle, AccountRecord, TelemetryResponse, TradeRecord } from "@/lib/types";
import { MARKETS } from "@/lib/types";
import { formatReunion, formatReunionShort, isStale } from "@/lib/time";
import { PausePlayControl } from "@/components/PausePlayControl";
import { LiveMiniChart } from "@/components/LiveMiniChart";
import { MacdAdxChart } from "@/components/MacdAdxChart";
import { M1PriceMa8Chart } from "@/components/M1PriceMa8Chart";
import { tradesFor, type ChartTradesByAccount } from "@/components/TradeDots";
// CDC-209 (Roland 24/12 01:59) : courbe MA 8 repassee en M1.
// CDC-207 (Roland 24/12) : courbe MA 8 M5 + niveaux + ronds verts dans la fenetre MACD de la page principale, affichage seulement
import { VerifierRobot } from "@/components/VerifierRobot";
import { R1_MARK, R2_MARK, splitBySpeaker, stripAdxMentions, stripSpeakerMarks } from "@/lib/alignment";
import { RobotMascot, type AvatarMode, type RobotMood } from "@/components/RobotMascot";
import { SpidermanV1, type SpidermanReport, type IchimokuV105Report } from "@/components/SpidermanV1";
// CDC-259 : l'ancien Spiderman de PI v1.02 reste sur la vue du compte 6736239.
import { SpidermanPi } from "@/components/SpidermanPi";
import { IchimokuV105Chart } from "@/components/IchimokuV105Chart";
import {
  buildAllAccountsBriefing,
  buildAllAccountsShortUpdate,
  buildDialogueOnlyScript,
  buildMarketBriefing,
  buildShortMarketUpdate,
  liveCue,
  localizeCue,
  moodLine,
  spokenText,
  testVoiceLine,
  withSharedMarkets,
  type SpeechLang,
} from "@/lib/speech";

const ALL = "tous";

// Affichage seulement : le compte 6736239 tourne avec PI v1.02 (PEI_BoomCrash_Auto_v102, magic 777562)
// depuis le 21/12 07:29 (heure de La Reunion). Les libelles affiches pour ce compte reprennent ses conditions,
// sans modifier la telemetrie ni les robots. Les autres comptes gardent leurs libelles.
const PI_ACCOUNT = "6736239";
const PI_NAME = "PI v1.02";
// CDC-259 (Roland 30/12/2026) : la page d'accueil montre maintenant Ichimoku v105 (magic 778520) sur le compte 6778180,
// a la place de PI v1.02. Affichage seulement : aucun robot n'est touche. Le compte 6736239 garde PI v1.02.
const V105_ACCOUNT = "6778180";
const V105_NAME = "Ichimoku v105";
const V105_MARKETS = ["BOOM_100", "CRASH_100"];
const V105_CONDITIONS = "Ichimoku (30, 2, 40) · retournements des deux lignes sur la même bougie M1 clôturée · Boom 100 vend quand la verte et la rouge redescendent ensemble (verte ≥ 84 et rouge ≥ 74 sur la bougie précédente) · Crash 100 achète quand la verte et la rouge remontent ensemble (verte ≤ 15 et rouge ≤ 26 sur la bougie précédente) · une entrée par sommet ou creux · 1 position de 0,01 lot · TP 62 pts · pas de stop loss · M1";

const PI_CONDITIONS = "lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · sans Spiderman v1 · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché";

type PodcastPhase = "off" | "speaking" | "waiting";

const APP_BUILD = "Radio v13 · Duo MACD Pur";

/** Débloque les vidéos de bouche des 2 robots dans le geste tactile mobile (iOS Safari / Android Chrome). */
function primeSpeakerVideos() {
  if (typeof document === "undefined") return;
  document.querySelectorAll<HTMLVideoElement>("video[data-speaker-video]").forEach((v) => {
    v.muted = true;
    v.play().catch(() => undefined);
  });
}

/** Flux radio MP3 continu généré par le serveur (comme une radio en direct, continue écran éteint). */
function radioStreamUrl(account: string, lang: SpeechLang, mode: "full" | "short"): string {
  const params = new URLSearchParams({ account, lang: lang === "rcf" ? "rcf" : "fr", mode, t: String(Date.now()) });
  return `/api/audio-stream?${params.toString()}`;
}

function frVoice(speaker: 1 | 2 = 1): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices();
  const frVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("fr"));
  if (frVoices.length === 0) return null;
  const r1 =
    frVoices.find((v) => /henri|thomas|paul|nicolas|male|homme/i.test(v.name)) ||
    frVoices.find((v) => v.lang.toLowerCase() === "fr-fr") ||
    frVoices[0];
  if (speaker === 1) return r1;
  return (
    frVoices.find((v) => v !== r1 && /denise|am[eé]lie|audrey|eloise|marie|julie|female|femme/i.test(v.name)) ||
    frVoices.find((v) => v !== r1) ||
    r1
  );
}

let speakToken = 0;

/** Lit un texte en respectant les tours [R1]/[R2] (deux voix distinctes + suivi du robot qui parle). */
function speakFrench(
  rawText: string,
  onStart?: () => void,
  onEnd?: () => void,
  onSpeaker?: (speaker: 1 | 2) => void,
) {
  if (!window.speechSynthesis) {
    onEnd?.();
    return;
  }
  const token = ++speakToken;
  const runs = splitBySpeaker(rawText);
  const queue: { speaker: 1 | 2; text: string }[] = [];
  for (const run of runs) {
    const clean = stripSpeakerMarks(run.text).trim();
    if (!clean) continue;
    const parts = (clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean]).map((c) => c.trim()).filter(Boolean);
    for (const part of parts) queue.push({ speaker: run.speaker, text: part });
  }
  if (queue.length === 0) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  onStart?.();
  let index = 0;
  const finish = () => {
    if (token === speakToken) onEnd?.();
  };
  const next = () => {
    if (token !== speakToken) return;
    if (index >= queue.length) {
      finish();
      return;
    }
    const item = queue[index++];
    onSpeaker?.(item.speaker);
    const utter = new SpeechSynthesisUtterance(item.text);
    utter.lang = "fr-FR";
    const voice = frVoice(item.speaker);
    if (voice) utter.voice = voice;
    utter.rate = item.speaker === 2 ? 1.04 : 1;
    utter.pitch = item.speaker === 2 ? 1.18 : 0.96;
    utter.onend = () => next();
    utter.onerror = () => finish();
    window.speechSynthesis.speak(utter);
  };
  next();
  const totalLen = queue.reduce((n, q) => n + q.text.length, 0);
  const fallback = Math.max(4000, totalLen * 110);
  window.setTimeout(() => {
    if (token === speakToken && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) onEnd?.();
  }, fallback);
}

function robotMood(account: AccountBundle | null, lang: SpeechLang): { mood: RobotMood; label: string } {
  const markets = account?.live.markets ?? [];
  if (markets.some((market) => market.positions > 0 || marketStatus(market) === "Cassure déclenchée")) {
    return { mood: "alert", label: moodLine(lang, "open") };
  }
  if (markets.some((market) => approachingBreakout(market))) {
    return { mood: "alert", label: moodLine(lang, "approach") };
  }
  return { mood: "think", label: moodLine(lang, "think") };
}

export default function HomePage() {
  const [data, setData] = useState<TelemetryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>(V105_ACCOUNT);
  // CDC-191 : bougies M1 publiees pour l'affichage (/api/spikes, m1_bars), pour le graphique de prix des cartes du compte 6736239
  const [m1Bars, setM1Bars] = useState<Record<string, [number, number, number, number, number][]>>({});
  // CDC-218 : trades par compte et par marche, pour les points d'entree et de fermeture
  const [chartTrades, setChartTrades] = useState<ChartTradesByAccount>(null);
  const [spiderman, setSpiderman] = useState<SpidermanReport>(null);
  // CDC-259 : statut Ichimoku v105 (compte 6778180) publie par le pont
  const [ichimoku, setIchimoku] = useState<IchimokuV105Report>(null);
  // CDC-259 : ?compte=6736239 ouvre directement la vue d'un compte (affichage seulement)
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("compte");
    if (wanted && /^\d+$/.test(wanted)) setSelected(wanted);
  }, []);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch("/api/spikes", { cache: "no-store" });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          m1_bars?: Record<string, [number, number, number, number, number][]> | null;
          spike_counters?: { chart_trades?: ChartTradesByAccount; spiderman_v1?: SpidermanReport; ichimoku_v105?: IchimokuV105Report } | null;
        };
        if (!stop && payload.m1_bars) setM1Bars(payload.m1_bars);
        // CDC-218 : trades PI v1.02 reconstruits par le pont (points entree / fermeture)
        const ct = payload.spike_counters?.chart_trades;
        if (!stop && ct && typeof ct === "object") setChartTrades(ct);
        const sp = payload.spike_counters?.spiderman_v1;
        if (!stop && sp && typeof sp === "object") setSpiderman(sp);
        const ic = payload.spike_counters?.ichimoku_v105;
        if (!stop && ic && typeof ic === "object") setIchimoku(ic);
      } catch {
        // affichage seulement : on garde les dernieres bougies recues
      }
    };
    void load();
    const id = window.setInterval(() => void load(), 10000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, []);
  const [marketFilter, setMarketFilter] = useState<string>("Tous");
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceReady, setVoiceReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [modal, setModal] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState<1 | 2 | null>(null);
  const [dialoguePlaying, setDialoguePlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [radioPlayTick, setRadioPlayTick] = useState(0);
  const dialogueAudioRef = useRef<HTMLAudioElement | null>(null);
  const dialogueTokenRef = useRef(0);
  const [lang, setLang] = useState<SpeechLang>("rcf");
  const [avatar, setAvatar] = useState<AvatarMode>("visage");
  const [spokenOverride, setSpokenOverride] = useState<string | null>(null);
  const spoken = useRef<Set<string>>(new Set());
  const voiceOnRef = useRef(false);
  const langRef = useRef<SpeechLang>("rcf");
  const dataRef = useRef<TelemetryResponse | null>(null);
  const selectedRef = useRef<string>(V105_ACCOUNT);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const podcastRef = useRef(false);
  const radioModeRef = useRef<"full" | "short">("short");
  const radioErrorsRef = useRef(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const [podcastPhase, setPodcastPhase] = useState<PodcastPhase>("off");

  useEffect(() => {
    voiceOnRef.current = voiceOn;
  }, [voiceOn]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // Titre de l'onglet : PI v1.02 quand le compte 6736239 est affiche (affichage seulement).
  useEffect(() => {
    document.title = selected === V105_ACCOUNT ? "Ichimoku v105 — Agent & Robot Live" : selected === PI_ACCOUNT ? "PI v1.02 — Agent & Robot Live" : "PEI Cassure M5 — Agent & Robot Live";
  }, [selected]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pei-voix-dits");
      if (saved) spoken.current = new Set(JSON.parse(saved) as string[]);
      setVoiceOn(localStorage.getItem("pei-voix") === "1");
      const savedLang = localStorage.getItem("pei-langue");
      if (savedLang === "fr" || savedLang === "rcf") setLang(savedLang);
      const savedAvatar = localStorage.getItem("pei-avatar");
      if (savedAvatar === "visage" || savedAvatar === "robot") setAvatar(savedAvatar);
    } catch {
      /* stockage local indisponible */
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => setVoiceReady(Boolean(frVoice()) || window.speechSynthesis.getVoices().length > 0);
    }
  }, []);

  const refresh = useCallback(async (manual = false) => {
    try {
      const response = await fetch("/api/telemetry", { cache: "no-store" });
      if (!response.ok) throw new Error("Lecture des relevés impossible.");
      const next = (await response.json()) as TelemetryResponse;
      setData(next);
      setError(null);
      if (manual) setRefreshedAt(new Date().toISOString());
      const pending = next.accounts.flatMap((account) => account.voice.filter((line) => line.speakNow && !spoken.current.has(line.id)));
      if (pending.length > 0) {
        const ids = pending.map((line) => line.id);
        ids.forEach((id) => spoken.current.add(id));
        localStorage.setItem("pei-voix-dits", JSON.stringify([...spoken.current].slice(-200)));
        if (voiceOnRef.current && !podcastRef.current) {
          const line = spokenText(pending[pending.length - 1], langRef.current);
          setSpokenOverride(line);
          speakFrench(line, () => setSpeaking(true), () => { setSpeaking(false); setActiveSpeaker(null); }, (s) => setActiveSpeaker(s));
        } else if (voiceOnRef.current) {
          setSpokenOverride(spokenText(pending[pending.length - 1], langRef.current));
        }
        fetch("/api/telemetry", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        }).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de chargement.");
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const accounts = data?.accounts ?? [];
  const current = accounts.find((a) => a.meta.id === selected) ?? null;
  const stale = current ? isStale(current.live.updatedAt) : isStale(data?.updatedAt);
  const live = current?.live.account;

  // CDC-259 : tickets des trades Ichimoku v105 du compte 6778180 (reconnus par le pont)
  const v105Tickets = useMemo(() => {
    const set = new Set<string>();
    const bySym = chartTrades?.[V105_ACCOUNT];
    if (bySym) for (const list of Object.values(bySym)) for (const t of list ?? []) if (t && t.robot === "ichimoku_v105") set.add(String(t.ticket));
    return set;
  }, [chartTrades]);
  const isV105 = selected === V105_ACCOUNT;

  const trades = useMemo(() => {
    let source = selected === ALL ? accounts.flatMap((a) => a.trades.map((t) => ({ ...t, accountId: a.meta.id }))) : (current?.trades ?? []).map((t) => ({ ...t, accountId: current?.meta.id ?? "" }));
    if (selected === V105_ACCOUNT) {
      // Le sens vient des deals reconnus par le pont (la telemetrie du compte 6778180 marque tous les trades "VENTE").
      const sides = new Map<string, string>();
      const bySym = chartTrades?.[V105_ACCOUNT];
      if (bySym) for (const list of Object.values(bySym)) for (const t of list ?? []) if (t && t.robot === "ichimoku_v105") sides.set(String(t.ticket), t.side === "buy" ? "ACHAT" : "VENTE");
      source = source
        .filter((t) => v105Tickets.has(String(t.ticket)) && V105_MARKETS.includes(t.market))
        .map((t) => ({ ...t, side: (sides.get(String(t.ticket)) as typeof t.side | undefined) ?? t.side }));
    }
    return source
      .filter((t) => marketFilter === "Tous" || t.market === marketFilter)
      .sort((a, b) => b.time.localeCompare(a.time));
  }, [accounts, current, marketFilter, selected, v105Tickets]);

  const voiceLines = selected === ALL ? accounts.flatMap((a) => a.voice) : current?.voice ?? [];
  const lastVoice = [...voiceLines].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  // Affichage seulement : positions et citations du compte Ichimoku v105.
  const v105Counts = V105_MARKETS.map((sym) => {
    const m = ichimoku?.markets?.[sym];
    if (m?.present && m.open_positions !== undefined && m.open_positions !== "") {
      const n = Number(m.open_positions);
      if (Number.isFinite(n)) return n;
    }
    return (chartTrades?.[V105_ACCOUNT]?.[sym] ?? []).filter((t) => t && t.robot === "ichimoku_v105" && !t.closed).length;
  });
  const v105Total = v105Counts.reduce((sum, n) => sum + n, 0);
  const v105Bubble = lang === "rcf"
    ? `Mi guette les retournements Ichimoku v105 su Boom 100 et Crash 100 en M1. ${v105Total} position${v105Total > 1 ? "s" : ""} ouverte${v105Total > 1 ? "s" : ""}.`
    : `Je surveille les retournements Ichimoku v105 sur Boom 100 et Crash 100 en M1. ${v105Total} position${v105Total > 1 ? "s" : ""} ouverte${v105Total > 1 ? "s" : ""}.`;

  const moodAccount = selected === ALL ? accounts.find((account) => account.meta.id === "6736239") ?? accounts[0] ?? null : current;
  const mood = isV105
    ? (v105Total > 0
      ? { mood: "alert" as const, label: moodLine(lang, "open") }
      : { mood: "think" as const, label: lang === "rcf" ? "Mi guette Boom 100 et Crash 100 en M1, tranquille." : "Je surveille Boom 100 et Crash 100 en M1." })
    : robotMood(moodAccount, lang);
  const fallbackCue = liveCue(moodAccount);
  const latestLine = lastVoice ? spokenText(lastVoice, lang) : isV105 ? v105Bubble : localizeCue(fallbackCue.cue, lang, fallbackCue.market);
  const bubbleLine = stripSpeakerMarks(spokenOverride ?? latestLine);
  const duoBase = selected === ALL ? accounts.find((a) => a.meta.id === "6736239") ?? accounts[0] ?? null : current;
  const duoAccount = duoBase ? withSharedMarkets(duoBase, accounts) : null;


  function briefingText(short: boolean, snapshot?: TelemetryResponse | null, accountId?: string): string {
    const source = snapshot ?? dataRef.current ?? data;
    const sel = accountId ?? selectedRef.current;
    const list = source?.accounts ?? [];
    const language = langRef.current;
    if (list.length === 0) {
      return language === "rcf" ? "Mi na pas encore reçu les relevés MT5, attend un ti peu." : "Je n'ai pas encore reçu les relevés MT5, attends un petit peu.";
    }
    if (sel === ALL) return short ? buildAllAccountsShortUpdate(list, language) : buildAllAccountsBriefing(list, language);
    const account = list.find((a) => a.meta.id === sel) ?? list[0];
    const enriched = withSharedMarkets(account, list);
    return short ? buildShortMarketUpdate(enriched, language) : buildMarketBriefing(enriched, language);
  }

  /** Doit être appelé directement depuis un clic pour débloquer la voix sur mobile. */
  function speakBriefing(short: boolean) {
    const text = briefingText(short);
    setSpokenOverride(text);
    speakFrench(text, () => setSpeaking(true), () => { setSpeaking(false); setActiveSpeaker(null); }, (s) => setActiveSpeaker(s));
  }

  // ---------------------------------------------------------------------------
  // Radio marché (écran éteint) : un flux MP3 continu /api/audio-stream, comme une
  // radio en direct. Le flux ne s'arrête jamais (fond sonore très doux entre les
  // points), donc Android/iOS gardent la lecture même téléphone verrouillé.
  // ---------------------------------------------------------------------------

  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible" && !wakeLockRef.current) {
        const lock = await navigator.wakeLock.request("screen");
        lock.addEventListener("release", () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null;
        });
        wakeLockRef.current = lock;
      }
    } catch {
      /* wake lock non disponible */
    }
  }

  function releaseWakeLock() {
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    lock?.release().catch(() => undefined);
  }

  function setMediaState(state: MediaSessionPlaybackState) {
    try {
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = state;
    } catch {
      /* mediaSession partiel */
    }
  }

  function setupMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: "PEI Robot Live — Radio Marché",
        artist: "Trader 974 · En direct",
        album: "PEI Cassure M5",
        artwork: [
          { src: "/avatar-trader-974.jpg", sizes: "512x512", type: "image/jpeg" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      });
      navigator.mediaSession.setActionHandler("play", () => resumePodcast());
      navigator.mediaSession.setActionHandler("pause", () => pausePodcast());
      navigator.mediaSession.setActionHandler("nexttrack", () => reconnectRadio("full"));
      try {
        navigator.mediaSession.setActionHandler("previoustrack", () => reconnectRadio("full"));
      } catch {
        /* action non supportée */
      }
    } catch {
      /* mediaSession partiel */
    }
  }

  /** Branche l'élément audio sur le flux radio et lance la lecture. */
  function connectRadio(mode: "full" | "short", userGesture: boolean) {
    const audio = audioRef.current;
    if (!audio) return;
    radioModeRef.current = mode;
    setPodcastPhase("speaking");
    audio.src = radioStreamUrl(selectedRef.current, langRef.current, mode);
    const promise = audio.play();
    if (promise) {
      promise.catch((err: unknown) => {
        if (!podcastRef.current) return;
        const name = err && typeof err === "object" && "name" in err ? String((err as { name: string }).name) : "";
        if (name === "AbortError") return; // flux remplacé par un autre
        // Jamais de retour à la voix du navigateur quand l'écran est verrouillé.
        if (userGesture && document.visibilityState === "visible") fallbackToSpeech(briefingText(mode === "short"));
      });
    }
  }

  /** Reconnexion (bouton « suivant » de l'écran verrouillé, coupure du flux). */
  function reconnectRadio(mode: "full" | "short") {
    if (!podcastRef.current) return;
    connectRadio(mode, false);
  }

  /** Si la lecture audio échoue vraiment pendant que la page est visible, on revient à la voix du navigateur. */
  function fallbackToSpeech(text?: string) {
    podcastRef.current = false;
    setPodcastPhase("off");
    const line = text ?? briefingText(false);
    setSpokenOverride(line);
    speakFrench(line, () => setSpeaking(true), () => { setSpeaking(false); setActiveSpeaker(null); }, (s) => setActiveSpeaker(s));
  }

  function onAudioEnded() {
    // Un flux radio ne se termine pas : s'il se coupe, on se reconnecte.
    if (!podcastRef.current) return;
    window.setTimeout(() => reconnectRadio(radioModeRef.current), 500);
  }

  function onAudioError() {
    if (!podcastRef.current) return;
    if (document.visibilityState === "visible" && radioErrorsRef.current >= 2) {
      fallbackToSpeech();
      return;
    }
    radioErrorsRef.current++;
    window.setTimeout(() => reconnectRadio(radioModeRef.current), 1500);
  }

  function pausePodcast() {
    audioRef.current?.pause();
    setSpeaking(false);
    setMediaState("paused");
  }

  function resumePodcast() {
    const audio = audioRef.current;
    if (!audio || !podcastRef.current) return;
    // Repart sur le direct plutôt que sur un vieux tampon.
    connectRadio(radioModeRef.current, false);
  }

  /** Active la radio et lance le flux (appelé directement depuis un clic pour débloquer l'audio mobile). */
  function startPodcast(mode: "full" | "short") {
    primeSpeakerVideos();
    setAudioError(null);
    stopDialogue();
    podcastRef.current = true;
    radioErrorsRef.current = 0;
    window.speechSynthesis?.cancel();
    speakToken++;
    setupMediaSession();
    setMediaState("playing");
    requestWakeLock();
    if (!voiceOnRef.current) enableVoice(true);
    connectRadio(mode, true);
  }

  function stopDialogue() {
    dialogueTokenRef.current++;
    const audio = dialogueAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    window.speechSynthesis?.cancel();
    speakToken++;
    setDialoguePlaying(false);
    setSpeaking(false);
    setActiveSpeaker(null);
  }

  async function playDialogue() {
    if (dialoguePlaying) {
      stopDialogue();
      return;
    }
    // IMPORTANT mobile (iOS Safari / Android Chrome) : débloquer vidéos + audio SYNCHRONEMENT dans le clic !
    primeSpeakerVideos();
    setAudioError(null);
    if (podcastRef.current) stopPodcast();
    window.speechSynthesis?.cancel();
    speakToken++;
    const token = ++dialogueTokenRef.current;
    const list = dataRef.current?.accounts ?? [];
    const wanted = selectedRef.current;
    const raw =
      (wanted !== ALL ? list.find((a) => a.meta.id === wanted) : undefined) ??
      list.find((a) => a.meta.id === "6736239") ??
      list[0];
    const target = raw ? withSharedMarkets(raw, list) : null;
    const script = target
      ? buildDialogueOnlyScript(target, langRef.current)
      : "Premier robot : en attente des données MT5. " + R2_MARK + " Deuxième robot : je surveille dès que les marchés arrivent.";
    const runs = splitBySpeaker(script);
    if (runs.length === 0) return;

    const audio = dialogueAudioRef.current;
    if (!audio) return;

    const langParam = langRef.current === "rcf" ? "rcf" : "fr";
    const now = Date.now();
    const urls = runs.map((run, idx) => {
      const marked = (run.speaker === 2 ? R2_MARK : R1_MARK) + " " + run.text;
      return `/api/audio-briefing?lang=${langParam}&text=${encodeURIComponent(marked)}&t=${now + idx}`;
    });

    setDialoguePlaying(true);
    setSpeaking(true);
    setActiveSpeaker(runs[0].speaker);
    setSpokenOverride(stripSpeakerMarks(script));

    // Tour 1 lancé SYNCHRONEMENT dans le geste utilisateur (aucun await avant audio.play() !)
    audio.src = urls[0];
    const firstPlayPromise = audio.play();

    // Pendant que le Tour 1 joue, on précharge en parallèle les tours suivants (le chien cyber !) en mémoire.
    const prefetches = urls.slice(1).map((u) =>
      fetch(u)
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => (blob ? URL.createObjectURL(blob) : null))
        .catch(() => null),
    );

    const objectUrls: string[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("Audio Tour 1 indisponible"));
        if (firstPlayPromise) firstPlayPromise.catch(reject);
      });

      for (let i = 1; i < runs.length; i++) {
        if (dialogueTokenRef.current !== token) break;
        const blobUrl = await prefetches[i - 1];
        if (blobUrl) objectUrls.push(blobUrl);
        if (dialogueTokenRef.current !== token) break;
        setActiveSpeaker(runs[i].speaker);
        setSpeaking(true);
        primeSpeakerVideos();
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error(`Audio Tour ${i + 1} indisponible`));
          audio.src = blobUrl ?? urls[i];
          const p = audio.play();
          if (p) p.catch(reject);
        });
      }
    } catch (err) {
      if (dialogueTokenRef.current === token) {
        const msg = err instanceof Error ? err.message : "Lecture bloquée par le téléphone";
        setAudioError(`Son bloqué ou interrompu (${msg}) — repli sur la voix du téléphone.`);
        speakFrench(
          script,
          () => setSpeaking(true),
          () => {
            if (dialogueTokenRef.current === token) {
              setDialoguePlaying(false);
              setSpeaking(false);
              setActiveSpeaker(null);
            }
          },
          (s) => {
            if (dialogueTokenRef.current === token) {
              setActiveSpeaker(s);
              primeSpeakerVideos();
            }
          },
        );
        for (const u of objectUrls) URL.revokeObjectURL(u);
        return;
      }
    }
    for (const u of objectUrls) URL.revokeObjectURL(u);
    if (dialogueTokenRef.current === token) {
      setDialoguePlaying(false);
      setSpeaking(false);
      setActiveSpeaker(null);
    }
  }

  function stopPodcast() {
    podcastRef.current = false;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setPodcastPhase("off");
    setSpeaking(false);
    setActiveSpeaker(null);
    setMediaState("none");
    releaseWakeLock();
  }

  function voicePoint() {
    setVoiceReady(true);
    // Reconnecte le flux en demandant le point complet.
    startPodcast("full");
  }

  function toggleVoice() {
    if (voiceOn) {
      stopPodcast();
      enableVoice(false);
      return;
    }
    setVoiceReady(true);
    startPodcast("short");
  }

  useEffect(() => {
    if (podcastPhase !== "speaking" || dialoguePlaying || radioPlayTick === 0) return;
    setActiveSpeaker(1);
    primeSpeakerVideos();
    const toDog = window.setTimeout(() => {
      setActiveSpeaker(2);
      primeSpeakerVideos();
    }, 9500);
    const backR1 = window.setTimeout(() => {
      setActiveSpeaker(1);
      primeSpeakerVideos();
    }, 26500);
    return () => {
      window.clearTimeout(toDog);
      window.clearTimeout(backR1);
    };
  }, [podcastPhase, dialoguePlaying, radioPlayTick]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && podcastRef.current) requestWakeLock();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!voiceOnRef.current) return;
      if (podcastRef.current) return; // le mode podcast enchaîne lui-même les points
      if (document.visibilityState !== "visible") return;
      if (window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) return;
      const text = briefingText(true);
      setSpokenOverride(text);
      speakFrench(text, () => setSpeaking(true), () => { setSpeaking(false); setActiveSpeaker(null); }, (s) => setActiveSpeaker(s));
    }, 60000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function enableVoice(on: boolean) {
    setVoiceOn(on);
    voiceOnRef.current = on;
    localStorage.setItem("pei-voix", on ? "1" : "0");
    if (!on) {
      window.speechSynthesis?.cancel();
      setSpeaking(false);
    }
  }

  function chooseLang(next: SpeechLang) {
    setLang(next);
    localStorage.setItem("pei-langue", next);
    setSpokenOverride(null);
  }

  function chooseAvatar(next: AvatarMode) {
    setAvatar(next);
    try {
      localStorage.setItem("pei-avatar", next);
    } catch {
      /* stockage local indisponible */
    }
  }

  function testVoice() {
    primeSpeakerVideos();
    setAudioError(null);
    setVoiceReady(true);
    if (podcastRef.current) stopPodcast();
    const line = testVoiceLine(lang);
    setSpokenOverride(line);
    speakFrench(line, () => setSpeaking(true), () => { setSpeaking(false); setActiveSpeaker(null); }, (s) => setActiveSpeaker(s));
    if (!voiceOn) enableVoice(true);
  }

  async function submitNote(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    setBusy(true);
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: current.meta.id, texte: note }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.erreur || "Note refusée.");
      setNote("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Note refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const form = new FormData(event.currentTarget);
    const body = {
      login: String(form.get("login") || ""),
      serveur: String(form.get("serveur") || "Headway-Demo"),
      nom: String(form.get("nom") || ""),
      devise: String(form.get("devise") || "USD"),
      strategie: String(form.get("strategie") || "PEI_CassureM5_Auto_v100"),
      modeAutonome: form.get("modeAutonome") === "on",
    };
    const response = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json();
    if (!response.ok) {
      setFormError(payload.erreur || "Ajout impossible.");
      return;
    }
    setModal(false);
    setSelected(payload.account.id);
    await refresh();
  }

  return (
    <main className="app">
      <audio ref={dialogueAudioRef} playsInline preload="none" style={{ display: "none" }} />
      <audio
        ref={audioRef}
        playsInline
        preload="none"
        onEnded={onAudioEnded}
        onError={onAudioError}
        onPlay={() => {
          if (!podcastRef.current) return;
          setMediaState("playing");
          setSpeaking(true);
          setPodcastPhase("speaking");
        }}
        onPlaying={() => {
          if (!podcastRef.current) return;
          radioErrorsRef.current = 0;
          setSpeaking(true);
          setPodcastPhase("speaking");
          setRadioPlayTick((t) => t + 1);
          primeSpeakerVideos();
        }}
        onPause={() => {
          if (podcastRef.current) setSpeaking(false);
        }}
        style={{ display: "none" }}
      />
      <header className="topbar">
        <div className="brandrow">
          <div>
            <div className="kicker">{selected === V105_ACCOUNT ? V105_NAME : selected === PI_ACCOUNT ? PI_NAME : "PEI Cassure M5"}</div>
            <h1>Agent &amp; Robot Live</h1>
            <p className="muted small">Suivi Roland · heure de La Réunion (UTC+4)</p>
            <p className="muted small" data-build={APP_BUILD}>{selected === V105_ACCOUNT ? `${V105_NAME} · compte 6778180 · ${V105_CONDITIONS}` : selected === PI_ACCOUNT ? "PI v1.02 · lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · sans Spiderman v1 · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché" : APP_BUILD}</p>
          </div>
          <div className="live" aria-live="polite">
            <span className={stale ? "dot stale" : "dot"} />
            {stale ? "Relevé ancien de plus de 2 minutes" : "Relevé frais"}
          </div>
        </div>

        {selected !== ALL && live && current && (
          <>
            <p className="small">
              Compte {current.meta.login} · {current.meta.server} · {current.meta.currency} · Levier {current.meta.leverage}
            </p>
            <div className="metrics">
              <div className="metric"><span>Solde</span><strong>{formatMoney(live.balance, live.currency)}</strong></div>
              <div className="metric"><span>Équité</span><strong>{formatMoney(live.equity, live.currency)}</strong></div>
              <div className="metric"><span>Flottant</span><strong className={live.floating < 0 ? "neg" : "pos"}>{signedMoney(live.floating, live.currency)}</strong></div>
              <div className="metric"><span>Marge libre</span><strong>{formatMoney(live.freeMargin, live.currency)}</strong></div>
              <div className="metric"><span>Positions ouvertes</span><strong>{isV105 ? (live.openPositions ?? 0) + v105Total : live.openPositions}</strong></div>
            </div>
            <div className="badges">
              <span className={live.connected ? "badge ok" : "badge bad"}>{live.connected ? "Connecté" : "Déconnecté"}</span>
              <span className={live.autoTrading ? "badge ok" : "badge warn"}>{live.autoTrading ? "AutoTrading ON" : "AutoTrading OFF"}</span>
              <span className="badge">Magic {selected === V105_ACCOUNT ? 778520 : selected === PI_ACCOUNT ? 777562 : live.magic}</span>
              <span className="badge">Dernier relevé {formatReunion(current.live.updatedAt)}</span>
            </div>
          </>
        )}

      {selected === ALL && (
          <p className="small muted">Vue consolidée de tous les comptes Headway enregistrés.</p>
        )}

        {selected !== ALL && current && !live && (
          <p className="badge warn">Statut : {current.meta.status}</p>
        )}

        {current?.live.seeded && current.live.seedLabel && (
          <p className="seednote">{current.live.seedLabel}. Les relevés suivants remplaceront cette photographie dès que le pont MT5 publiera.</p>
        )}

        <nav className="viewnav" aria-label="Vues">
          <a className="chip active" href="/">{selected === V105_ACCOUNT ? V105_NAME : selected === PI_ACCOUNT ? PI_NAME : "Robot MACD"}</a>
          <a className="chip" href="/spikes">Compteur Spikes</a>
        </nav>

        {/* CDC-195 : boutons PAUSE / PLAY du PI seulement (jamais Cassure M5), affiches sur la vue d'un compte, pas sur Tous les comptes ni sur /spikes */}
        {selected !== ALL && selected !== V105_ACCOUNT && <PausePlayControl robot="pi" />}

        <div className="actions">
          <button className="btn primary" onClick={() => refresh(true)}>Actualiser maintenant</button>
          {refreshedAt && <span className="muted small">Page relue à {formatReunion(refreshedAt)}</span>}
        </div>
        {error && <p className="erreur">{error}</p>}
      </header>

      {selected === V105_ACCOUNT && (
        <SpidermanV1 report={spiderman} chartTrades={chartTrades} ichimoku={ichimoku} />
      )}
      {(selected === ALL || selected === PI_ACCOUNT || selected === "6096827") && (
        <SpidermanPi report={spiderman} chartTrades={chartTrades} />
      )}

      <section className="account-switch">
        <div className="chips">
          <button className={selected === ALL ? "chip active" : "chip"} onClick={() => setSelected(ALL)}>Tous les comptes</button>
          {accounts.map((account) => (
            <button
              key={account.meta.id}
              className={selected === account.meta.id ? "chip active" : "chip"}
              onClick={() => setSelected(account.meta.id)}
            >
              {account.meta.label} · {account.meta.login}
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => setModal(true)}>Ajouter un compte MT5 Headway</button>
      </section>

      <section className="voicebar">
        <div className="duo-robots">
        <RobotMascot
          mood={mood.mood}
          speaking={speaking && activeSpeaker !== 2}
          line={bubbleLine}
          moodLabel={speaking && activeSpeaker !== 2 ? moodLine(lang, "speak") : mood.label}
          avatar={avatar}
        />
        <VerifierRobot
          markets={duoAccount?.live.markets ?? []}
          trades={duoAccount?.trades ?? []}
          speaking={speaking && activeSpeaker === 2}
          activeSpeaker={speaking ? activeSpeaker : null}
          accountLabel={duoAccount ? `Compte ${duoAccount.meta.login}` : undefined}
          piLabels={(duoAccount?.meta.id ?? "") === PI_ACCOUNT}
          v105Labels={selected === V105_ACCOUNT}
          onPlayDialogue={playDialogue}
          dialoguePlaying={dialoguePlaying}
        />
        </div>
        <div className="brandrow">
          <div>
            <div className="kicker">Voix de l&apos;Agent</div>
            {speaking && activeSpeaker && (
              <p aria-live="polite">
                <span className={activeSpeaker === 2 ? "speaker-banner is-r2" : "speaker-banner"}>
                  {activeSpeaker === 2 ? "🐕 2e Robot (Chien cyber) parle…" : "🤖 1er Robot (Trader 974) parle…"}
                </span>
              </p>
            )}
            {audioError && <p className="erreur small">{audioError}</p>}
            <p className="voice-text">{bubbleLine}</p>
            {podcastPhase !== "off" && (
              <p className="badges" aria-live="polite">
                <span className="badge ok">
                  {podcastPhase === "speaking" ? "🔊 " : "⏳ "}
                  Radio marché en direct · fonctionne écran éteint
                </span>
              </p>
            )}
            <p className="muted small">{lastVoice ? formatReunion(lastVoice.at) : "En attente du premier commentaire."}</p>
          </div>
          <div className="actions">
            <button className={voiceOn ? "btn danger" : "btn primary"} onClick={toggleVoice}>
              {voiceOn ? "Couper la voix" : "Activer la voix"}
            </button>
            <button className="btn primary" onClick={voicePoint}>Faire le point vocal</button>
            <button className="btn" onClick={testVoice}>Tester la voix</button>
            <div className="lang-toggle" role="group" aria-label="Langue de la voix">
              <button className={lang === "fr" ? "chip active" : "chip"} onClick={() => chooseLang("fr")}>Français</button>
              <button className={lang === "rcf" ? "chip active" : "chip"} onClick={() => chooseLang("rcf")}>Créole 974</button>
            </div>
            <div className="lang-toggle" role="group" aria-label="Affichage de l'agent">
              <button className={avatar === "visage" ? "chip active" : "chip"} onClick={() => chooseAvatar("visage")} aria-pressed={avatar === "visage"}>Visage</button>
              <button className={avatar === "robot" ? "chip active" : "chip"} onClick={() => chooseAvatar("robot")} aria-pressed={avatar === "robot"}>Robot</button>
            </div>
          </div>
        </div>
        <p className="muted small">
          {voiceOn
            ? podcastPhase !== "off"
              ? lang === "rcf"
                ? "Radio marché en direct : le robot i cause même si le téléphone lé verrouillé. « Activer la voix » i commence par un point court ; « Faire le point vocal » i donne le point complet. Entre deux points, i ena un ti fond sonore doux pendant environ 35 secondes. Su l'écran verrouillé, le bouton « suivant » relance un point complet."
                : "Radio marché en direct : je parle même si le téléphone est verrouillé. « Activer la voix » commence par un point court ; « Faire le point vocal » donne le point complet. Entre deux points, un fond sonore très doux continue pendant environ 35 secondes. Sur l'écran verrouillé, le bouton « suivant » relance un point complet."
              : lang === "rcf"
              ? "La voix est active : le robot cause en créole 974, lu avec la voix française du téléphone. Toutes les minutes, i fait le point su le bilan et les marchés."
              : "La voix est active : les nouveaux commentaires sont lus en français, et toutes les minutes je fais le point sur le bilan et les marchés."
            : "La voix est coupée. Touchez « Tester la voix » pour autoriser le son sur le téléphone."}
          {voiceReady ? "" : ""}
        </p>
      </section>

      {selected === ALL && (
        <section className="panel">
          <h2>Tous les comptes</h2>
          <div className="overview">
            {accounts.map((account) => (
              <article key={account.meta.id}>
                <strong>{account.meta.label} · {account.meta.login}</strong>
                <p className="small muted">{account.meta.server} · {account.meta.id === PI_ACCOUNT ? `${PI_NAME} · ${PI_CONDITIONS}` : account.meta.strategy} · {account.meta.status}</p>
                {account.live.account ? (
                  <p>
                    Solde {formatMoney(account.live.account.balance, account.live.account.currency)} · Équité {formatMoney(account.live.account.equity, account.live.account.currency)} · Flottant {signedMoney(account.live.account.floating, account.live.account.currency)}
                  </p>
                ) : (
                  <p>En attente du premier relevé MT5.</p>
                )}
                <button className="btn" onClick={() => setSelected(account.meta.id)}>Ouvrir ce compte</button>
              </article>
            ))}
          </div>
        </section>
      )}

      {selected !== ALL && current && (
        <div className="grid-2">
          <AgentPanel account={current} lang={lang} note={note} setNote={setNote} onSubmit={submitNote} busy={busy} />
          <section className="panel">
            <h2>{current.meta.id === V105_ACCOUNT ? `${V105_NAME} — Boom 100 et Crash 100 en M1` : current.meta.id === PI_ACCOUNT ? `${PI_NAME} — les 4 marchés M1` : "Robot — les 4 marchés M5"}</h2>
            {current.meta.id === V105_ACCOUNT ? (
              <p className="muted small">{V105_NAME} (PEI_Ichimoku_v105) · compte 6778180 · Magic 778520 · {V105_CONDITIONS}</p>
            ) : current.meta.id === PI_ACCOUNT ? (
              <p className="muted small">{PI_NAME} (PEI_BoomCrash_Auto_v102) · Magic 777562 · {PI_CONDITIONS}</p>
            ) : (
              <p className="muted small">{current.meta.strategy} · Magic 778100 · spread maximum 40 pts</p>
            )}
            <div className="markets">
              {(current.live.markets.length ? current.live.markets : []).filter((market) => current.meta.id !== V105_ACCOUNT || V105_MARKETS.includes(market.symbol)).map((market) => {
                const v105 = current.meta.id === V105_ACCOUNT;
                const v105m = ichimoku?.markets?.[market.symbol];
                const v105Open = v105 ? (v105Counts[V105_MARKETS.indexOf(market.symbol)] ?? 0) : 0;
                const status = marketStatus(market);
                const gap = breakoutGap(market);
                const spreadRatio = Math.min(100, (market.spread / market.spreadMax) * 100);
                // Les deux comptes sont chez Headway : reprendre les cotations fraîches du même marché si elles manquent ici.
                const sharedQuote = v105 && (!(market.bid > 0) || !(market.ask > 0))
                  ? accounts.filter((a) => a.meta.id !== current.meta.id && !isStale(a.live.updatedAt))
                      .map((a) => a.live.markets.find((m) => m.symbol === market.symbol))
                      .find((m) => m && m.bid > 0 && m.ask > 0)
                  : undefined;
                const bid = sharedQuote ? sharedQuote.bid : market.bid;
                const ask = sharedQuote ? sharedQuote.ask : market.ask;
                const spread = sharedQuote ? sharedQuote.spread : market.spread;
                const displayedSpreadRatio = sharedQuote ? Math.min(100, (spread / market.spreadMax) * 100) : spreadRatio;
                const proximity = Math.max(0, Math.min(100, 100 - (Math.max(gap, 0) / 1200) * 100));
                return (
                  <article className="market" key={market.symbol}>
                    <header>
                      <strong>{market.symbol}</strong>
                      <span className={market.direction === "VENTE seule" ? "dir-sell" : "dir-buy"}>{market.direction}</span>
                    </header>
                    {v105 ? (
                      <p className="small muted">{market.symbol === "BOOM_100" ? "Vente : verte et rouge redescendent ensemble sur la même bougie M1 clôturée (bougie précédente : verte ≥ 84 et rouge ≥ 74)" : "Achat : verte et rouge remontent ensemble sur la même bougie M1 clôturée (bougie précédente : verte ≤ 15 et rouge ≤ 26)"} · 1 × 0,01 lot · TP 62 pts · pas de stop loss · M1</p>
                    ) : current.meta.id === PI_ACCOUNT ? (
                      <p className="small muted">TP 62 pts · pas de stop loss · lot 0,02 · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · sans Spiderman v1 · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché</p>
                    ) : (
                      <p className="small muted">
                        TP/SL {market.tp}/{market.sl} pts · lot {formatLot(market.lot)} · M5 · {market.lookback} bougies
                      </p>
                    )}
                    <div className="quotes">
                      <div><span className="muted small">Bid</span><div>{formatPrice(bid)}</div></div>
                      <div><span className="muted small">Ask</span><div>{formatPrice(ask)}</div></div>
                      <div><span className="muted small">Spread</span><div>{spread}/{market.spreadMax}</div></div>
                    </div>
                    <div className={spread > market.spreadMax ? "spreadbar hot" : "spreadbar"} aria-label={`Spread ${spread} sur ${market.spreadMax}`}>
                      <i style={{ width: `${displayedSpreadRatio}%` }} />
                    </div>
                    {!v105 && current.meta.id !== PI_ACCOUNT && (
                      <p className="small">
                        Cassure : dernier close M5 {formatPrice(market.close1)} · niveau {formatPrice(market.niveau)} · écart {formatPoints(gap)} pts
                      </p>
                    )}
                    {!v105 && current.meta.id !== PI_ACCOUNT && (
                    <div className="gapbar" aria-label="Proximité de la cassure">
                      <i style={{ width: `${market.positions > 0 || gap < 0 ? 100 : proximity}%` }} />
                    </div>
                    )}
                    {v105 ? (
                      <div className="badges">
                        <span className={v105Open > 0 ? "badge ok" : "badge"}>{v105Open > 0 ? `${v105Open} position${v105Open > 1 ? "s" : ""} Ichimoku v105 ouverte${v105Open > 1 ? "s" : ""}` : "Aucune position Ichimoku v105 ouverte"}</span>
                        <span className="badge">{V105_NAME}</span>
                        {v105m?.present && <span className="badge">Verte {v105m.green ?? "—"} · rouge {v105m.red ?? "—"}</span>}
                        {v105m?.present && v105m.fresh === false && <span className="badge warn">Relevé ancien</span>}
                      </div>
                    ) : current.meta.id === PI_ACCOUNT ? (
                      <div className="badges">
                        <span className={market.positions > 0 ? "badge ok" : "badge"}>{market.positions > 0 ? "Position ouverte" : "Aucune position ouverte"}</span>
                        <span className="badge">{PI_NAME}</span>
                      </div>
                    ) : (
                      <div className="badges">
                        <span className={status === "En attente de cassure" ? "badge" : "badge ok"}>{status}</span>
                        {approachingBreakout(market) && <span className="badge warn">Approche de la cassure</span>}
                      </div>
                    )}
                    {v105 ? (
                      <p className="small">Dernière action : {v105m?.present ? (v105m.derniere_action ?? "—") + (v105m.heure_reunion ? ` (relevé ${v105m.heure_reunion.slice(11, 16)})` : "") : "relevé Ichimoku v105 pas encore reçu"}</p>
                    ) : (
                      <p className="small">Dernière action : {market.derniereAction}</p>
                    )}
                    {v105 && (
                      <IchimokuV105Chart sym={market.symbol} bars={m1Bars[market.symbol]} trades={tradesFor(chartTrades, V105_ACCOUNT, market.symbol, "ichimoku_v105")} />
                    )}
                    {current.meta.id === PI_ACCOUNT && (
                      <M1PriceMa8Chart sym={market.symbol} bars={m1Bars[market.symbol]} trades={tradesFor(chartTrades, PI_ACCOUNT, market.symbol, "pi_v102")} />
                    )}
                    {!v105 && (market.indicatorSeries?.length ?? 0) > 1 && <MacdAdxChart market={market} ma8Bars={current.meta.id === PI_ACCOUNT ? m1Bars[market.symbol] : undefined} />}
                  </article>
                );
              })}
              {current.live.markets.length === 0 && <p className="muted">Aucun marché reçu pour ce compte. Le pont MT5 n&apos;a pas encore publié.</p>}
            </div>
          </section>
        </div>
      )}

      <section className="panel">
        <h2>{isV105 ? "Ordres et trades Ichimoku v105" : "Ordres et trades du robot"}</h2>
        {isV105 && <p className="muted small">Seulement les trades Ichimoku v105 du compte 6778180, sur Boom 100 et Crash 100.</p>}
        {!isV105 && (
        <TradeExplanations
          accounts={selected === ALL ? accounts : current ? [current] : []}
          marketFilter={marketFilter}
        />
        )}
        {!isV105 && (
        <LiveMiniChart
          markets={(selected === ALL ? accounts.find((a) => a.meta.id === "6736239") ?? accounts[0] : current)?.live.markets ?? []}
          trades={(selected === ALL ? accounts.find((a) => a.meta.id === "6736239") ?? accounts[0] : current)?.trades ?? []}
          piLabels={((selected === ALL ? accounts.find((a) => a.meta.id === "6736239") ?? accounts[0] : current)?.meta.id ?? "") === PI_ACCOUNT}
        />
        )}
        <div className="chips">
          {["Tous", ...(isV105 ? V105_MARKETS : MARKETS)].map((market) => (
            <button key={market} className={marketFilter === market ? "chip active" : "chip"} onClick={() => setMarketFilter(market)}>
              {market}
            </button>
          ))}
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Heure</th>
                <th>Compte</th>
                <th>Marché</th>
                <th>Sens</th>
                <th>Lot</th>
                <th>Entrée</th>
                <th>SL</th>
                <th>TP</th>
                <th>Ticket</th>
                <th>Statut</th>
                <th>PnL</th>
                <th>Contrôle du point d&apos;entrée</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((trade) => (
                <TradeRow key={`${trade.accountId}-${trade.ticket}`} trade={trade} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="cards">
          {trades.map((trade) => (
            <article className="tradecard" key={`${trade.accountId}-${trade.ticket}-m`}>
              <strong>{trade.market} · {trade.side} · {trade.status}</strong>
              <span className="small">{formatReunion(trade.time)} · compte {trade.accountId}</span>
              <span>Lot {formatLot(trade.lot)} · entrée {formatPrice(trade.entry)} · SL {formatPrice(trade.sl)} · TP {formatPrice(trade.tp)}</span>
              <span>Ticket {trade.ticket} · PnL {trade.pnl === null ? "en cours" : signedMoney(trade.pnl)}</span>
              <span>Contrôle du point d&apos;entrée : {trade.entryCheck}</span>
              {trade.entryExplanation && (
                <span className="explain">
                  <span><b>Comment il a pris le trade :</b> {trade.entryExplanation.how}</span>
                  <span><b>Pourquoi il a pris le trade :</b> {stripAdxMentions(trade.entryExplanation.why)}</span>
                </span>
              )}
            </article>
          ))}
        </div>
        {trades.length === 0 && <p className="muted">Aucun trade pour ce filtre.</p>}
      </section>

      {modal && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="ajout-compte">
          <form className="modal" onSubmit={submitAccount}>
            <h2 id="ajout-compte">Ajouter un compte MT5 Headway</h2>
            <p className="notice">
              N&apos;indiquez aucun mot de passe ici. Une fois le compte ajouté, son statut passe à « En attente de connexion MT5 ».
              Chef de cabinet le connecte ensuite de façon sécurisée avec le mot de passe conservé dans votre Vault, puis diffuse ses relevés en direct dans cette application.
            </p>
            <label>Numéro de compte
              <input name="login" inputMode="numeric" required placeholder="Numéro du compte" />
            </label>
            <label>Serveur
              <select name="serveur" defaultValue="Headway-Demo">
                <option value="Headway-Demo">Headway-Demo</option>
                <option value="Headway-Real">Headway-Real</option>
              </select>
            </label>
            <label>Nom / libellé
              <input name="nom" placeholder="Compte secondaire" />
            </label>
            <label>Devise
              <input name="devise" defaultValue="USD" />
            </label>
            <label>Stratégie
              <input name="strategie" defaultValue="PEI_CassureM5_Auto_v100" />
            </label>
            <label className="check">
              <input name="modeAutonome" type="checkbox" defaultChecked /> Mode autonome
            </label>
            {formError && <p className="erreur">{formError}</p>}
            <div className="actions">
              <button className="btn primary" type="submit">Enregistrer le compte</button>
              <button className="btn" type="button" onClick={() => setModal(false)}>Annuler</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function explainStatus(trade: TradeRecord): string {
  if (trade.status === "Ouvert") return "en cours";
  if (trade.status === "TP") return "fermé au TP";
  if (trade.status === "SL") return "fermé au SL";
  return "fermé";
}

function TradeExplanations({ accounts, marketFilter }: { accounts: AccountBundle[]; marketFilter: string }) {
  const groups = accounts
    .map((a) => {
      const list = (a.trades ?? []).filter((t) => t.entryExplanation && (marketFilter === "Tous" || t.market === marketFilter));
      const open = list.filter((t) => t.status === "Ouvert").sort((x, y) => y.time.localeCompare(x.time));
      const closed = list.filter((t) => t.status !== "Ouvert").sort((x, y) => y.time.localeCompare(x.time)).slice(0, 3);
      return { account: a, trades: [...open, ...closed], openCount: a.live.account?.openPositions ?? open.length };
    })
    .filter((g) => g.trades.length > 0 || g.openCount > 0);
  if (groups.length === 0) return null;
  return (
    <div className="explains">
      <h3>Comment et pourquoi chaque trade a été pris</h3>
      {groups.map(({ account, trades, openCount }) => (
        <div key={account.meta.id} className="explaingroup">
          {accounts.length > 1 && <p className="small"><b>Compte {account.meta.login || account.meta.id}</b></p>}
          {trades.every((t) => t.status !== "Ouvert") && (
            <p className="muted small">
              {openCount > 0
                ? openCount + " position" + (openCount > 1 ? "s" : "") + " ouverte" + (openCount > 1 ? "s" : "") + " sur ce compte, mais le détail de ces positions n'est pas encore reçu."
                : "Aucune position ouverte en ce moment : voici les derniers trades fermés. Pour le prochain trade, le robot attend les conditions expliquées dans les marchés plus haut."}
            </p>
          )}
          {trades.map((t) => (
            <article key={account.meta.id + "-" + t.ticket + "-x"} className={t.status === "Ouvert" ? "explaincard open" : "explaincard"}>
              <strong>
                {t.status === "Ouvert" ? "Position ouverte" : "Trade récent"} · {t.market.replace("_", " ")} · {t.side} · {explainStatus(t)}
              </strong>
              <span className="small">{formatReunion(t.time)} · lot {formatLot(t.lot)} · entrée {formatPrice(t.entry)}</span>
              <p><b>Comment il a pris le trade :</b> {t.entryExplanation?.how}</p>
              <p><b>Pourquoi il a pris le trade :</b> {stripAdxMentions(t.entryExplanation?.why ?? "")}</p>
            </article>
          ))}
        </div>
      ))}
    </div>
  );
}

function TradeRow({ trade }: { trade: TradeRecord & { accountId: string } }) {
  return (
    <>
    <tr>
      <td>{formatReunionShort(trade.time)}</td>
      <td>{trade.accountId}</td>
      <td>{trade.market}</td>
      <td>{trade.side}</td>
      <td>{formatLot(trade.lot)}</td>
      <td>{formatPrice(trade.entry)}</td>
      <td>{formatPrice(trade.sl)}</td>
      <td>{formatPrice(trade.tp)}</td>
      <td>{trade.ticket}</td>
      <td>{trade.status}</td>
      <td>{trade.pnl === null ? "—" : signedMoney(trade.pnl)}</td>
      <td>{trade.entryCheck}</td>
    </tr>
    {trade.entryExplanation && (
      <tr className="explainrow">
        <td colSpan={12}>
          <b>Comment il a pris le trade :</b> {trade.entryExplanation.how}<br />
          <b>Pourquoi il a pris le trade :</b> {stripAdxMentions(trade.entryExplanation.why)}
        </td>
      </tr>
    )}
    </>
  );
}

function AgentPanel({
  account,
  lang,
  note,
  setNote,
  onSubmit,
  busy,
}: {
  account: AccountBundle;
  lang: SpeechLang;
  note: string;
  setNote: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  busy: boolean;
}) {
  const log = [...account.agentLog].sort((a, b) => b.at.localeCompare(a.at));
  const voice = [...account.voice].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <section className="panel">
      <h2>Chef de cabinet — Patron des lots &amp; décisions</h2>
      <p className="muted small">{account.meta.id === V105_ACCOUNT ? "Le petit robot ci-dessus suit Boom 100 et Crash 100 en M1 et commente à voix haute." : account.meta.id === PI_ACCOUNT ? "Le petit robot ci-dessus suit les 4 marchés M1 et commente à voix haute." : "Le petit robot ci-dessus suit les 4 marchés M5 et commente à voix haute."}</p>
      <div className="badges">
        <span className="badge ok">
          {account.meta.autonomous
            ? `Gestion autonome des lots et réglages sur ${account.meta.login}`
            : `Mode manuel sur ${account.meta.login}`}
        </span>
        <span className="badge">{account.meta.status}</span>
      </div>
      <div className="rules">
        {account.meta.id === V105_ACCOUNT ? (
          <>
            <p><strong>Robot actif.</strong> {V105_NAME} (PEI_Ichimoku_v105, magic 778520) sur le compte 6778180, sur BOOM_100 et CRASH_100, en M1. Il prend les retournements Ichimoku (30, 2, 40) des deux lignes sur la même bougie M1 clôturée : Boom 100 vend quand la verte et la rouge redescendent ensemble (verte ≥ 84 et rouge ≥ 74 sur la bougie précédente) ; Crash 100 achète quand la verte et la rouge remontent ensemble (verte ≤ 15 et rouge ≤ 26 sur la bougie précédente). Une seule entrée par sommet ou creux.</p>
            <p><strong>Conditions.</strong> 1 position de 0,01 lot par signal · TP 62 pts · pas de stop loss · pas de nouveau signal tant qu&apos;une position est ouverte sur le marché.</p>
          </>
        ) : account.meta.id === PI_ACCOUNT ? (
          <>
            <p><strong>Robot actif.</strong> {PI_NAME} (PEI_BoomCrash_Auto_v102) sur BOOM_100, BOOM_200, CRASH_100 et CRASH_200. Unité de temps M1. Signal entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · sans Spiderman v1 · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché, trading actif 24h/24 (pause quotidienne 09h00–14h00 retirée).</p>
            <p><strong>Conditions.</strong> Lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · sans Spiderman v1 · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché.</p>
          </>
        ) : (
        <>
        <p><strong>Règles actives.</strong> Cassure M5 sur 12 bougies. BOOM en vente seule : Close[1] &lt; Min(Low[2..13]). CRASH en achat seul : Close[1] &gt; Max(High[2..13]). Une position maximum par marché. Spread maximum 40 points.</p>
        <p><strong>Politique de lot.</strong> 0,01 lot, soit environ 2 USD de risque sur un stop de 200 points et environ 3 USD sur un stop de 300 points. Montée progressive prévue selon la croissance du solde.</p>
        </>
        )}
      </div>
      <h3>Commentaires parlés</h3>
      <div className="journal">
        {voice.map((line) => (
          <div className="event" key={line.id}>
            <time>{formatReunion(line.at)}</time>
            <div>{spokenText(line, lang)}</div>
          </div>
        ))}
        {voice.length === 0 && <p className="muted">Aucun commentaire vocal pour ce compte.</p>}
      </div>
      <h3>Journal de l&apos;Agent</h3>
      <div className="journal">
        {log.map((event) => (
          <div className="event" key={event.id}>
            <time>{formatReunion(event.at)} · {event.source === "roland" ? "Note de Roland" : event.source === "systeme" ? "Système" : "Agent"}</time>
            <div>{event.text}</div>
          </div>
        ))}
      </div>
      <form className="noteform" onSubmit={onSubmit}>
        <label htmlFor="note-agent">Ajouter une note ou une décision</label>
        <textarea id="note-agent" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. : conserver le lot 0,01 tant que le solde reste sous 150 USD." />
        <button className="btn primary" disabled={busy || note.trim().length < 2} type="submit">Enregistrer la note</button>
      </form>
    </section>
  );
}
