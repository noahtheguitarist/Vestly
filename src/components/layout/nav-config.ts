import {
  LayoutDashboard,
  LineChart,
  Wallet,
  Star,
  Target,
  BookOpen,
  Bot,
  ClipboardList,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/plan", label: "Your plan", icon: ClipboardList },
  // Day trading is a headline feature, so it gets a permanent nav slot rather than
  // living only behind the desktop-only mode toggle.
  { href: "/trade", label: "Day trading", icon: Bot },
  { href: "/markets", label: "Markets", icon: LineChart },
  { href: "/finances", label: "Finances", icon: Wallet },
  { href: "/watchlist", label: "Watchlist", icon: Star },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/learn", label: "Learn", icon: BookOpen },
];
