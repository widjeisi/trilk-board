export function Wordmark() {
  return (
    <>
      <svg className="layer-mark" viewBox="0 0 40 40" width="27" height="27" aria-hidden="true">
        <rect width="40" height="40" rx="10" fill="currentColor" />
        <g fill="white" transform="translate(20 20) skewX(-12)">
          <rect x="-10.5" y="-5" width="5" height="18" rx="1" />
          <rect x="-2.5" y="-13" width="5" height="26" rx="1" />
          <rect x="5.5" y="-13" width="5" height="18" rx="1" />
        </g>
      </svg>
      <b>Trilk</b>
    </>
  );
}
