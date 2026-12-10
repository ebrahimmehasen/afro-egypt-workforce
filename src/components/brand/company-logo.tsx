import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The company logo, or — when there is no usable logo file — a plain wordmark made of the company name only (no imagery).
 * `src` is null when the file is missing (see logoOrNull in @/lib/brand-logo).
 */
export function CompanyLogo({
  src,
  name,
  width,
  height,
  priority,
  className,
}: {
  src: string | null | undefined;
  name: string;
  width: number;
  height: number;
  priority?: boolean;
  className?: string;
}) {
  if (!src) {
    return (
      <span
        data-testid="logo-wordmark"
        className={cn("inline-flex items-center justify-center text-center font-extrabold leading-tight text-foreground", className)}
        style={{ minWidth: width, minHeight: height }}
      >
        {name}
      </span>
    );
  }
  return <Image src={src} alt={name} width={width} height={height} priority={priority} className={cn("h-auto object-contain", className)} />;
}
