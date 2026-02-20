/**
 * ClawOS brand icon — a stylized hexagonal AI‑core emblem.
 * Three radiating "claw" strokes sit inside a rounded hex, evoking
 * both a neural hub and the project name.
 */
export function ClawOSIcon({ size = 32 }: { size?: number }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="ClawOS logo"
        >
            {/* Outer hex ring */}
            <path
                d="M32 4L56.5 18v28L32 60 7.5 46V18L32 4z"
                fill="url(#hex-gradient)"
                stroke="url(#stroke-gradient)"
                strokeWidth="2.5"
                strokeLinejoin="round"
            />

            {/* Inner glow circle */}
            <circle cx="32" cy="32" r="14" fill="url(#core-glow)" opacity="0.35" />

            {/* Central dot — the "eye" */}
            <circle cx="32" cy="32" r="4.5" fill="#fff" />

            {/* Three claw strokes */}
            <path
                d="M32 27.5V14"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
            />
            <path
                d="M26.1 34.4L15.5 41"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
            />
            <path
                d="M37.9 34.4L48.5 41"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
            />

            {/* Small accent dots at tips */}
            <circle cx="32" cy="12" r="2.2" fill="#a78bfa" />
            <circle cx="14" cy="42" r="2.2" fill="#818cf8" />
            <circle cx="50" cy="42" r="2.2" fill="#c084fc" />

            <defs>
                <linearGradient id="hex-gradient" x1="7" y1="4" x2="57" y2="60" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#6366f1" />
                    <stop offset="100%" stopColor="#a855f7" />
                </linearGradient>
                <linearGradient id="stroke-gradient" x1="7" y1="4" x2="57" y2="60" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#818cf8" />
                    <stop offset="100%" stopColor="#c084fc" />
                </linearGradient>
                <radialGradient id="core-glow" cx="32" cy="32" r="14" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#fff" stopOpacity="0.8" />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
                </radialGradient>
            </defs>
        </svg>
    );
}
