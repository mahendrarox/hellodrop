import {brandRed} from "../lib/brand";
import { LogoLockup } from "./logo-lockup";

export const LOGO_RED = brandRed;

export function LogoIcon({ size = 32, className }: { size?: number; className?: string }) {
  return <LogoLockup compact size={size} className={className} />;
}
