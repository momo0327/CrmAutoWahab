import logo1x from "@/assets/logo-white-1x.png";
import logo2x from "@/assets/logo-white-2x.png";
import logo3x from "@/assets/logo-white-3x.png";

/** Pre-sized files: letting the browser shrink the full-size logo makes its thin lines jagged. */
export function SidebarLogo() {
  return (
    <img
      src={logo1x}
      srcSet={`${logo1x} 1x, ${logo2x} 2x, ${logo3x} 3x`}
      width={156}
      height={28}
      alt="Auto Wahab Export"
      className="block w-[156px] h-7 max-w-none"
    />
  );
}
