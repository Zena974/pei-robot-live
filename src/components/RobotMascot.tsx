"use client";

import { useEffect, useRef } from "react";

export type RobotMood = "think" | "alert";
export type AvatarMode = "visage" | "robot";

export function RobotMascot({
  mood,
  speaking,
  line,
  moodLabel,
  avatar = "visage",
}: {
  mood: RobotMood;
  speaking: boolean;
  line: string;
  moodLabel: string;
  avatar?: AvatarMode;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (speaking) v.play().catch(() => undefined);
  }, [speaking, avatar]);

  return (
    <div className={`robot-stage mood-${mood}${speaking ? " is-speaking" : ""}`}>
      {avatar === "visage" ? (
        <div className={`avatar-figure${speaking ? " is-speaking" : ""} mood-${mood}`} role="img" aria-label="Avatar trader 974">
          <div className="avatar-ring">
            <video
              ref={videoRef}
              data-speaker-video="1"
              className="avatar-video object-cover"
              src="/avatar-trader-974.mp4?v=2"
              poster="/avatar-trader-974.jpg?v=2"
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label="Avatar trader 974 animé"
            />
            <img
              className="avatar-still"
              src="/avatar-trader-974.jpg?v=2"
              alt=""
              aria-hidden="true"
            />
            <span className="avatar-live-dot" title="En direct" />
          </div>
          <div className="avatar-wave" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i} className={`aw aw${i + 1}`} />
            ))}
          </div>
        </div>
      ) : (
      <div className="robot-figure" aria-hidden="true">
        <svg viewBox="0 0 220 250" role="img">
          <defs>
            <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#2a3d4c" />
              <stop offset="0.45" stopColor="#15232e" />
              <stop offset="1" stopColor="#0c161e" />
            </linearGradient>
            <linearGradient id="visor" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#12343a" />
              <stop offset="1" stopColor="#071418" />
            </linearGradient>
            <filter id="glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <ellipse cx="110" cy="232" rx="62" ry="8" fill="#041016" opacity="0.7" />

          <g className="robot-antenna">
            <line x1="110" y1="28" x2="110" y2="48" stroke="#2ee6a6" strokeWidth="3" />
            <circle className="robot-beacon" cx="110" cy="22" r="7" fill="#3dd68c" filter="url(#glow)" />
          </g>

          <rect x="48" y="46" width="124" height="92" rx="28" fill="url(#metal)" stroke="#2ee6a6" strokeWidth="2.5" />
          <rect x="62" y="62" width="96" height="52" rx="16" fill="url(#visor)" stroke="#1d6f78" strokeWidth="1.5" />

          <g className="robot-eyes">
            <g className="robot-eye">
              <ellipse cx="88" cy="88" rx="14" ry="15" fill="#062026" />
              <circle className="robot-pupil" cx="88" cy="88" r="6.5" fill="#5cf0ff" filter="url(#glow)" />
              <circle cx="90.5" cy="85.5" r="2" fill="#e9ffff" />
              <rect className="robot-lid" x="73" y="72" width="30" height="32" rx="10" fill="#12343a" />
            </g>
            <g className="robot-eye">
              <ellipse cx="132" cy="88" rx="14" ry="15" fill="#062026" />
              <circle className="robot-pupil" cx="132" cy="88" r="6.5" fill="#5cf0ff" filter="url(#glow)" />
              <circle cx="134.5" cy="85.5" r="2" fill="#e9ffff" />
              <rect className="robot-lid" x="117" y="72" width="30" height="32" rx="10" fill="#12343a" />
            </g>
          </g>

          <g className="robot-mouth" filter="url(#glow)">
            <rect className="eq eq1" x="86" y="122" width="6" height="10" rx="2" fill="#2ee6a6" />
            <rect className="eq eq2" x="96" y="118" width="6" height="14" rx="2" fill="#5cf0ff" />
            <rect className="eq eq3" x="106" y="116" width="6" height="16" rx="2" fill="#2ee6a6" />
            <rect className="eq eq4" x="116" y="118" width="6" height="14" rx="2" fill="#5cf0ff" />
            <rect className="eq eq5" x="126" y="122" width="6" height="10" rx="2" fill="#2ee6a6" />
          </g>

          <rect x="70" y="142" width="80" height="62" rx="18" fill="url(#metal)" stroke="#2a5560" strokeWidth="2" />
          <rect x="92" y="158" width="36" height="22" rx="6" fill="#071418" stroke="#1d6f78" />
          <circle className="robot-core" cx="110" cy="169" r="5" fill="#3dd68c" filter="url(#glow)" />

          <g className="robot-arm robot-arm-think">
            <path d="M70 156 C42 168, 38 196, 62 206" fill="none" stroke="#8aa0b0" strokeWidth="10" strokeLinecap="round" />
            <circle cx="78" cy="128" r="11" fill="#1b303c" stroke="#2ee6a6" strokeWidth="2" />
          </g>

          <g className="robot-arm robot-arm-alert">
            <path d="M150 156 C186 142, 196 112, 176 96" fill="none" stroke="#8aa0b0" strokeWidth="10" strokeLinecap="round" />
            <circle className="robot-hand" cx="172" cy="92" r="11" fill="#1b303c" stroke="#5cf0ff" strokeWidth="2" />
          </g>

          <rect x="82" y="200" width="18" height="22" rx="6" fill="#15232e" stroke="#2a5560" />
          <rect x="120" y="200" width="18" height="22" rx="6" fill="#15232e" stroke="#2a5560" />
        </svg>
      </div>
      )}
      <div className="robot-copy">
        <div className="kicker">{avatar === "visage" ? "Ton trader 974 en direct" : "Le petit robot qui réfléchit"}</div>
        <p className="robot-mood">{moodLabel}</p>
        <div className={`speech-bubble${speaking ? " talking" : ""}`} aria-live="polite">
          <span className="speech-who">Chef de cabinet</span>
          <p>{line}</p>
        </div>
      </div>
    </div>
  );
}
