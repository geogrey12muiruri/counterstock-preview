import { AUTH_SHEET_BRAND_MARK } from "@/components/auth/auth-glass-styles";
import { BrandMark } from "@/components/brand/BrandMark";

/** Brand block for the `header` slot of ModernAuthSheetCard. */
export function AuthSheetBrand() {
  return (
    <BrandMark
      href="/"
      layout="inline"
      size="sm"
      showTagline={false}
      className={AUTH_SHEET_BRAND_MARK}
    />
  );
}
