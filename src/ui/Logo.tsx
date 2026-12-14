// KD wordmark — vector version of the brand logo (bold grotesque K + D with a burgundy counter).
// Letters use --logo (ivory on dark, charcoal on light); the D's counter is always brand wine.
export const LOGO_VIEWBOX = '200 200 1610 800';
export const LOGO_K = 'M200 200H412V532L724 200H985L640 556L1005 1000H740L492 696L412 780V1000H200Z';
export const LOGO_D = 'M1060 200H1410C1688 200 1810 388 1810 600C1810 812 1688 1000 1410 1000H1060Z';
export const LOGO_COUNTER = 'M1272 368H1388C1528 368 1600 458 1600 600C1600 742 1528 832 1388 832H1272Z';

export function Logo({ height = 26, title = 'KD' }: { height?: number; title?: string }) {
  return (
    <svg className="logo" viewBox={LOGO_VIEWBOX} height={height} width={height * 2.0125} role="img" aria-label={title}>
      <path d={LOGO_K} fill="var(--logo)" />
      <path d={LOGO_D} fill="var(--logo)" />
      <path d={LOGO_COUNTER} fill="var(--wine)" />
    </svg>
  );
}
