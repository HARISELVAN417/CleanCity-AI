export default function BrandMark({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#15803D" />
      <path
        d="M9 21.5V12.5L13 10.5V21.5M13 21.5V8.5L19 10.5V21.5M19 21.5V13.5L23 14.5V21.5"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M7 22.5H25"
        stroke="#BBF7D0"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
