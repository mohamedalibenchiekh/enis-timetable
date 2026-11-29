import type { SVGProps } from 'react';

export type StatusIconName = 'error' | 'warning' | 'info' | 'success' | 'clock' | 'close';

type StatusIconProps = SVGProps<SVGSVGElement> & {
  name: StatusIconName;
};

/** Small vector status icons. The adjacent text always carries the meaning. */
export function StatusIcon({ name, className, ...props }: StatusIconProps) {
  const classes = ['status-icon', `status-icon--${name}`, className].filter(Boolean).join(' ');
  const base: SVGProps<SVGSVGElement> = {
    className: classes,
    viewBox: '0 0 16 16',
    width: '1em',
    height: '1em',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: 'false',
  };

  switch (name) {
    case 'error':
      return (
        <svg {...base} {...props}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5.5 5.5l5 5m0-5-5 5" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...base} {...props}>
          <path d="M8 1.8 15 14H1L8 1.8Z" />
          <path d="M8 6v3.4" />
          <circle cx="8" cy="11.6" r="0.7" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'info':
      return (
        <svg {...base} {...props}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.2v4" />
          <circle cx="8" cy="4.8" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'success':
      return (
        <svg {...base} {...props}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="m4.8 8.2 2.1 2.1 4.3-4.6" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...base} {...props}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 4.4V8l2.4 1.6" />
        </svg>
      );
    case 'close':
      return (
        <svg {...base} {...props}>
          <path d="m4 4 8 8m0-8-8 8" />
        </svg>
      );
  }
}
