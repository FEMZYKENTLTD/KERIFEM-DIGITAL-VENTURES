/**
 * Animated specialist-environment motifs for service heroes.
 * Pure SVG + CSS keyframes (see globals.css `svc-motif-*`) — no JS animation loop,
 * transform/opacity only, all motion disabled under prefers-reduced-motion.
 * shapeRendering tuned for crisp strokes; each motif is aria-hidden decorative.
 */
export default function ServiceMotif({ id }: { id: string }) {
  switch (id) {
    case 'software':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <rect x="20" y="18" width="360" height="150" rx="10" className="svc-panel" />
          <text x="38" y="48" className="svc-code svc-code-dim">
            $ kerifem build --scope
          </text>
          <text x="38" y="74" className="svc-code svc-code-a svc-type">
            ✓ workflow mapped
          </text>
          <text x="38" y="98" className="svc-code svc-code-a svc-type svc-d1">
            ✓ data model agreed
          </text>
          <text x="38" y="122" className="svc-code svc-code-a svc-type svc-d2">
            ✓ first release shipped
          </text>
          <text x="38" y="150" className="svc-code svc-code-dim svc-caret">
            ▌
          </text>
          <g className="svc-node-flow">
            <rect x="34" y="212" width="86" height="34" rx="8" className="svc-node" />
            <text x="77" y="233" textAnchor="middle" className="svc-node-label">
              brief
            </text>
            <rect x="157" y="212" width="86" height="34" rx="8" className="svc-node svc-node-mid" />
            <text x="200" y="233" textAnchor="middle" className="svc-node-label">
              build
            </text>
            <rect x="280" y="212" width="86" height="34" rx="8" className="svc-node svc-node-end" />
            <text x="323" y="233" textAnchor="middle" className="svc-node-label">
              handover
            </text>
            <circle r="4" className="svc-pulse">
              <animateMotion dur="3.2s" repeatCount="indefinite" path="M120 229 H280" />
            </circle>
          </g>
        </svg>
      );
    case 'web':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <g className="svc-browser">
            <rect x="30" y="30" width="340" height="205" rx="12" className="svc-panel" />
            <circle cx="52" cy="52" r="4.5" className="svc-dot-r" />
            <circle cx="68" cy="52" r="4.5" className="svc-dot-a" />
            <circle cx="84" cy="52" r="4.5" className="svc-dot-g" />
            <rect x="110" y="44" width="238" height="15" rx="7.5" className="svc-url" />
            <rect x="48" y="76" width="180" height="16" rx="4" className="svc-line-a" />
            <rect x="48" y="100" width="290" height="9" rx="4" className="svc-line-dim" />
            <rect x="48" y="116" width="262" height="9" rx="4" className="svc-line-dim" />
            <rect x="48" y="132" width="290" height="9" rx="4" className="svc-line-dim" />
            <rect x="48" y="158" width="96" height="34" rx="8" className="svc-cta" />
          </g>
          <g className="svc-viewport svc-vp-desktop">
            <rect x="262" y="146" width="92" height="70" rx="6" className="svc-device" />
            <rect x="272" y="158" width="72" height="7" rx="3.5" className="svc-line-dim" />
            <rect x="272" y="171" width="52" height="7" rx="3.5" className="svc-line-dim" />
          </g>
          <g className="svc-viewport svc-vp-mobile">
            <rect
              x="318"
              y="150"
              width="46"
              height="84"
              rx="9"
              className="svc-device svc-device-hot"
            />
            <rect x="327" y="164" width="28" height="6" rx="3" className="svc-line-dim" />
            <rect x="327" y="176" width="28" height="6" rx="3" className="svc-line-dim" />
            <rect x="327" y="188" width="18" height="6" rx="3" className="svc-line-dim" />
          </g>
          <text x="30" y="268" className="svc-code svc-code-dim">
            viewport: 375 → 768 → 1440
          </text>
        </svg>
      );
    case 'ai':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <g className="svc-ai-net">
            <line x1="70" y1="150" x2="160" y2="80" className="svc-synapse svc-d1" />
            <line x1="70" y1="150" x2="160" y2="150" className="svc-synapse svc-d2" />
            <line x1="70" y1="150" x2="160" y2="220" className="svc-synapse svc-d3" />
            <line x1="160" y1="80" x2="250" y2="110" className="svc-synapse svc-d2" />
            <line x1="160" y1="150" x2="250" y2="110" className="svc-synapse svc-d3" />
            <line x1="160" y1="150" x2="250" y2="195" className="svc-synapse svc-d1" />
            <line x1="160" y1="220" x2="250" y2="195" className="svc-synapse svc-d2" />
            <line x1="250" y1="110" x2="330" y2="150" className="svc-synapse svc-d1" />
            <line x1="250" y1="195" x2="330" y2="150" className="svc-synapse svc-d3" />
            <circle cx="70" cy="150" r="13" className="svc-ai-node svc-ai-in" />
            <circle cx="160" cy="80" r="11" className="svc-ai-node" />
            <circle cx="160" cy="150" r="11" className="svc-ai-node" />
            <circle cx="160" cy="220" r="11" className="svc-ai-node" />
            <circle cx="250" cy="110" r="11" className="svc-ai-node" />
            <circle cx="250" cy="195" r="11" className="svc-ai-node" />
            <circle cx="330" cy="150" r="14" className="svc-ai-node svc-ai-out" />
          </g>
          <text x="34" y="40" className="svc-code svc-code-dim">
            model → review → human decision
          </text>
          <text x="34" y="276" className="svc-code svc-code-dim">
            guardrails on every output
          </text>
        </svg>
      );
    case 'automation':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <path id="svc-flow-a" d="M40 92 C130 92 130 200 220 200" className="svc-flow-line" />
          <path
            id="svc-flow-b"
            d="M40 208 C130 208 130 100 220 100"
            className="svc-flow-line svc-d2"
          />
          <circle r="4.5" className="svc-pulse">
            <animateMotion dur="2.6s" repeatCount="indefinite">
              <mpath href="#svc-flow-a" />
            </animateMotion>
          </circle>
          <circle r="4.5" className="svc-pulse svc-pulse-b">
            <animateMotion dur="3.4s" repeatCount="indefinite">
              <mpath href="#svc-flow-b" />
            </animateMotion>
          </circle>
          <rect x="18" y="74" width="52" height="38" rx="9" className="svc-node" />
          <text x="44" y="97" textAnchor="middle" className="svc-node-label">
            form
          </text>
          <rect x="18" y="190" width="52" height="38" rx="9" className="svc-node" />
          <text x="44" y="213" textAnchor="middle" className="svc-node-label">
            sheet
          </text>
          <rect x="220" y="82" width="70" height="38" rx="9" className="svc-node svc-node-mid" />
          <text x="255" y="105" textAnchor="middle" className="svc-node-label">
            API
          </text>
          <rect x="220" y="182" width="70" height="38" rx="9" className="svc-node svc-node-mid" />
          <text x="255" y="205" textAnchor="middle" className="svc-node-label">
            queue
          </text>
          <rect x="322" y="130" width="58" height="44" rx="9" className="svc-node svc-node-end" />
          <text x="351" y="156" textAnchor="middle" className="svc-node-label">
            done
          </text>
          <line x1="290" y1="101" x2="322" y2="143" className="svc-flow-line svc-d3" />
          <line x1="290" y1="201" x2="322" y2="160" className="svc-flow-line svc-d3" />
          <text x="24" y="36" className="svc-code svc-code-dim">
            retry ×3 · dead-letter logged
          </text>
        </svg>
      );
    case 'design':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <text x="26" y="118" className="svc-type-hero svc-type-a">
            Aa
          </text>
          <text x="150" y="96" className="svc-type-serif svc-type-b">
            Rr
          </text>
          <g className="svc-swatches">
            <rect x="30" y="150" width="70" height="70" rx="10" className="svc-sw svc-sw-1" />
            <rect x="112" y="150" width="70" height="70" rx="10" className="svc-sw svc-sw-2" />
            <rect x="194" y="150" width="70" height="70" rx="10" className="svc-sw svc-sw-3" />
            <rect x="276" y="150" width="70" height="70" rx="10" className="svc-sw svc-sw-4" />
          </g>
          <line x1="26" y1="252" x2="374" y2="252" className="svc-baseline" />
          <text x="26" y="274" className="svc-code svc-code-dim">
            grid 8pt · contrast checked · export-ready
          </text>
        </svg>
      );
    case 'writing':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <rect x="96" y="18" width="208" height="252" rx="8" className="svc-panel" />
          <rect x="120" y="44" width="120" height="14" rx="3" className="svc-line-a" />
          <rect x="120" y="74" width="160" height="7" rx="3.5" className="svc-write-line svc-w1" />
          <rect x="120" y="92" width="160" height="7" rx="3.5" className="svc-write-line svc-w2" />
          <rect x="120" y="110" width="132" height="7" rx="3.5" className="svc-write-line svc-w3" />
          <rect x="120" y="140" width="160" height="7" rx="3.5" className="svc-write-line svc-w4" />
          <rect x="120" y="158" width="148" height="7" rx="3.5" className="svc-write-line svc-w5" />
          <rect x="120" y="188" width="160" height="7" rx="3.5" className="svc-write-line svc-w6" />
          <rect x="120" y="206" width="108" height="7" rx="3.5" className="svc-write-line svc-w7" />
          <g className="svc-check svc-check-1">
            <circle cx="286" cy="78" r="10" />
            <path d="M281.5 78.5 l3.4 3.4 6-6.4" />
          </g>
          <g className="svc-check svc-check-2">
            <circle cx="286" cy="144" r="10" />
            <path d="M281.5 144.5 l3.4 3.4 6-6.4" />
          </g>
        </svg>
      );
    case 'training':
      return (
        <svg viewBox="0 0 400 300" role="presentation" aria-hidden="true" className="svc-motif">
          <path d="M40 250 C110 250 120 170 200 170 C280 170 290 70 360 70" className="svc-path" />
          <g className="svc-level svc-level-1">
            <circle cx="40" cy="250" r="13" />
            <text x="40" y="255" textAnchor="middle" className="svc-level-num">
              1
            </text>
          </g>
          <g className="svc-level svc-level-2">
            <circle cx="200" cy="170" r="13" />
            <text x="200" y="175" textAnchor="middle" className="svc-level-num">
              2
            </text>
          </g>
          <g className="svc-level svc-level-3">
            <circle cx="360" cy="70" r="13" />
            <text x="360" y="75" textAnchor="middle" className="svc-level-num">
              3
            </text>
          </g>
          <text x="40" y="284" className="svc-code svc-code-dim">
            foundations
          </text>
          <text x="163" y="146" className="svc-code svc-code-dim">
            guided build
          </text>
          <text x="272" y="46" className="svc-code svc-code-dim">
            real project
          </text>
        </svg>
      );
    default:
      return null;
  }
}
