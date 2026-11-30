/** ShyftPay logo: colour version in light theme, all-white version in dark theme (swapped in CSS via data-theme, no flash). */
export default function Logo({ className = "h-8 w-auto" }: { className?: string }) {
  return (<>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/logo-light.svg" alt="ShyftPay" className={`logo-light ${className}`} />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/logo-dark.svg" alt="ShyftPay" className={`logo-dark ${className}`} />
  </>);
}
