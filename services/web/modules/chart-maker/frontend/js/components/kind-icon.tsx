import type { ChartKind } from '../draft'

/** A small drawing of each kind of chart */
export default function KindIcon({ kind }: { kind: ChartKind }) {
  const common = {
    viewBox: '0 0 48 32',
    className: 'chart-kind-icon',
    'aria-hidden': true,
  }
  switch (kind) {
    case 'bar':
      return (
        <svg {...common}>
          <path
            className="chart-icon-strong"
            d="M7 14h6v14H7zM21 6h6v22h-6zM35 17h6v11h-6z"
          />
          <path
            className="chart-icon-weak"
            d="M13 19h5v9h-5zM27 12h5v16h-5zM41 10h5v18h-5z"
          />
          <path d="M3 29h44" />
        </svg>
      )
    case 'histogram':
      return (
        <svg {...common}>
          <path
            className="chart-icon-strong"
            d="M6 23h7v5H6zM13 14h7v14h-7zM20 5h7v23h-7zM27 11h7v17h-7zM34 20h7v8h-7z"
          />
          <path d="M3 29h42" />
        </svg>
      )
    case 'box':
      return (
        <svg {...common}>
          <path d="M14 3v25M9 3h10M9 28h10M34 7v19M29 7h10M29 26h10" />
          <path className="chart-icon-strong" d="M7 10h14v12H7z" />
          <path className="chart-icon-weak" d="M27 12h14v9H27z" />
          <path className="chart-icon-line" d="M7 15h14M27 17h14" />
        </svg>
      )
    case 'pie':
      return (
        <svg {...common}>
          <circle className="chart-icon-weak" cx="24" cy="16" r="13" />
          <path
            className="chart-icon-strong"
            d="M24 16V3a13 13 0 0 1 8 23.2z"
          />
          <path className="chart-icon-line" d="M24 16L11.5 12.5" />
        </svg>
      )
    case 'curves':
      return (
        <svg {...common}>
          <path d="M5 2v27h41" />
          <path
            className="chart-icon-curve"
            d="M7 25C17 24 20 6 30 6s10 8 15 9"
          />
          <path className="chart-icon-second" d="M7 9c10 1 18 14 38 15" />
        </svg>
      )
  }
}
