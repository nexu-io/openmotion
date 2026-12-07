import { brand } from "../index.js";

/** Shared product wordmark rendered across application entries. */
export function BrandLogo({ compact = false, variant = "product" }: { compact?: boolean; variant?: "product" | "editor" }) {
  const label = variant === "editor" ? brand.editorName : brand.productName;
  return (
    <span
      role="img"
      aria-label={label}
      data-brand={variant}
      className={`motion-brand-lockup${compact ? " motion-brand-lockup--responsive" : ""}`}
    >
      <span className="motion-brand-lockup__primary" aria-hidden="true">LXZH</span>
      <span className="motion-brand-lockup__secondary" aria-hidden="true">Motion</span>
    </span>
  );
}
