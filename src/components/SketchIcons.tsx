import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const baseProps: SVGProps<SVGSVGElement> = {
  viewBox: '0 0 32 32',
  fill: 'none',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

/** Multi-color framed trend wave (Cerulean + Financial Teal) */
export function SketchWaveFrameIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M5.5 7.2C11.8 6.4 20.5 6.8 26.4 7.4C26.9 12.6 26.6 19.3 26.1 24.7C20.2 25.3 11.4 25.1 5.6 24.5C5.1 19.2 5.2 12.5 5.5 7.2Z"
        fill="#E0F2FE"
        fillOpacity="0.65"
        stroke="#0284C7"
      />
      <path
        d="M8.5 18.2C10.3 14.5 11.8 14.2 13.4 17.6C14.8 20.4 16.4 12.2 18.2 12.5C19.8 12.8 21.1 18.5 23.6 15.6"
        stroke="#0D6E66"
        strokeWidth="1.75"
      />
      <circle cx="23.6" cy="15.6" r="1.5" fill="#F59E0B" />
    </svg>
  );
}

/** Multi-color spiral audit eye / loop (Royal Indigo + Teal) */
export function SketchSpiralAuditIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="16" cy="16" r="9.8" fill="#EEF2FF" fillOpacity="0.7" />
      <path
        d="M16.2 8.2C21.6 8.1 25.6 11.7 25.4 16.4C25.2 21.2 20.9 24.6 15.7 24.5C10.3 24.4 6.7 20.6 7.1 15.6C7.4 11.4 11.1 8.8 15.4 9.2"
        stroke="#4338CA"
      />
      <path
        d="M16.1 12.4C18.8 12.3 20.8 14.1 20.6 16.5C20.4 18.9 18.3 20.5 15.7 20.4C13.1 20.3 11.5 18.4 11.9 16.1C12.2 14.1 14 12.8 15.9 13.1"
        stroke="#0D6E66"
      />
      <circle cx="16.1" cy="16.4" r="1.6" fill="#0D6E66" />
    </svg>
  );
}

/** Multi-color rounded checklist badge (Forest Emerald + Teal) */
export function SketchChecklistIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M8.2 6.8C13.5 6.1 18.8 6.3 23.8 7.1C24.5 12.8 24.3 19.1 23.5 24.8C18.5 25.6 13.1 25.5 8.1 24.6C7.4 18.9 7.6 12.6 8.2 6.8Z"
        fill="#ECFDF5"
        stroke="#0D6E66"
      />
      <path d="M11.6 12.5L13.4 14.2L17.1 10.6" stroke="#15803D" strokeWidth="1.75" />
      <path d="M19.5 12.6H21" stroke="#0D6E66" />
      <path d="M11.8 18.6C14.1 20.1 17.8 20.1 20.2 18.4" stroke="#0D9488" />
    </svg>
  );
}

/** Multi-color shrinking pack / box icon (Amber + Rose) */
export function SketchPackShrinkIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M6.4 10.5L16.1 6.2L25.6 10.4L16 14.8L6.4 10.5Z" fill="#FEF3C7" stroke="#D97706" />
      <path
        d="M6.5 10.6L6.9 21.6L16 25.8L25.2 21.4L25.5 10.5"
        fill="#FFFBEB"
        fillOpacity="0.6"
        stroke="#B45309"
      />
      <path d="M16 14.8V25.6" stroke="#B45309" />
      <path d="M11.2 8.4L20.5 12.6" stroke="#E11D48" strokeWidth="1.6" />
    </svg>
  );
}

/** Multi-color currency & locale balance icon (Emerald + Gold) */
export function SketchCurrencyIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M16.2 5.8C22.1 5.9 26.2 10.2 26 16.2C25.8 22.1 21.4 26.1 15.6 25.9C9.8 25.7 5.9 21.5 6.1 15.7C6.3 10.1 10.7 5.7 16.2 5.8Z"
        fill="#ECFDF5"
        stroke="#0D6E66"
      />
      <path
        d="M19.2 12.2C18.2 10.9 16.3 10.5 14.6 11.1C12.8 11.8 12.4 13.7 13.7 14.8C15.1 15.9 18.7 16.1 19.3 18.1C19.8 19.9 18.2 21.4 16 21.5C14.1 21.6 12.6 20.7 12 19.5"
        stroke="#0D6E66"
        strokeWidth="1.65"
      />
      <path d="M16.1 9.1V23.1" stroke="#D97706" />
    </svg>
  );
}

/** Multi-color linked tags / renamed SKU icon (Sky + Indigo) */
export function SketchLinkTagIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M13.5 18.6L10.4 21.7C8.8 23.3 6.3 23.2 5.1 21.6C3.9 20.1 4.2 17.7 5.8 16.2L9.4 12.7C11 11.2 13.4 11.3 14.6 12.9"
        stroke="#0284C7"
        strokeWidth="1.65"
      />
      <path
        d="M18.6 13.4L21.7 10.3C23.3 8.8 25.7 8.9 26.9 10.5C28.1 12 27.8 14.4 26.2 15.9L22.6 19.4C21 20.9 18.6 20.8 17.4 19.2"
        stroke="#4338CA"
        strokeWidth="1.65"
      />
      <path d="M12.6 19.3L19.4 12.7" stroke="#0D6E66" strokeWidth="1.7" />
    </svg>
  );
}

/** Multi-color anomaly alert triangle (Crimson + Amber) */
export function SketchAnomalyIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M15.8 6.4C16.2 6.4 25.9 22.8 25.7 23.7C25.5 24.6 6.4 24.8 6.2 23.8C6 22.9 15.4 6.4 15.8 6.4Z"
        fill="#FFF1F2"
        stroke="#BE123C"
      />
      <path d="M16 12.2L15.9 18" stroke="#D97706" strokeWidth="1.75" />
      <circle cx="15.9" cy="21.2" r="1.25" fill="#BE123C" />
    </svg>
  );
}

/** Multi-color upload document icon (Sky + Teal) */
export function SketchUploadDocIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M9.2 5.8C13.5 5.4 16.5 5.6 19.6 5.9L24.2 10.5C24.5 15.8 24.3 20.8 24 25.6C18.9 26.1 13.4 26 8.8 25.6C8.5 19.4 8.7 12.2 9.2 5.8Z"
        fill="#F0FDFA"
        stroke="#0D6E66"
      />
      <path d="M19.3 6.1C19.3 8.1 19.4 9.5 19.6 10.7C21.1 10.8 22.6 10.8 24 10.6" stroke="#0284C7" />
      <path d="M16.2 21.4V14.2" stroke="#0284C7" strokeWidth="1.65" />
      <path d="M13.1 17.1L16.2 13.9L19.4 17.1" stroke="#0D6E66" strokeWidth="1.65" />
    </svg>
  );
}

/** Multi-color spreadsheet grid sheet (Emerald + Teal) */
export function SketchSheetIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M7.5 6.4C13.1 5.9 19.2 6.1 24.5 6.5C24.9 12.6 24.7 19.2 24.3 25.2C18.9 25.7 13 25.6 7.4 25.1C7 19.1 7.1 12.4 7.5 6.4Z"
        fill="#ECFDF5"
        stroke="#0D6E66"
      />
      <path d="M7.8 12.1H24.2" stroke="#0D6E66" />
      <path d="M7.8 18.2H24.2" stroke="#10B981" />
      <path d="M14.1 6.4V25.1" stroke="#0D6E66" />
    </svg>
  );
}

/** Multi-color PDF document icon (Rose + Amber) */
export function SketchPdfDocIcon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path
        d="M8.8 5.9C12.9 5.6 16.2 5.7 19.4 6L24.1 10.7C24.4 15.8 24.2 20.9 23.9 25.5C18.8 26 13.3 25.9 8.6 25.5C8.3 19.3 8.5 12.2 8.8 5.9Z"
        fill="#FFF1F2"
        stroke="#BE123C"
      />
      <path d="M19.2 6.2V10.8H23.8" stroke="#E11D48" />
      <path d="M11.6 15.4H20.4" stroke="#D97706" strokeWidth="1.65" />
      <path d="M11.6 19.2H18.2" stroke="#BE123C" />
      <path d="M11.6 22.6H16.1" stroke="#FDA4AF" />
    </svg>
  );
}
