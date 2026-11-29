import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  Code2,
  Globe,
  GraduationCap,
  Headphones,
  HeartPulse,
  House,
  IndianRupee,
  Landmark,
  Megaphone,
  Palette,
  Sprout,
  TrendingUp,
  Truck,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

/**
 * Icons selectable for categories (stored by name in `Category.icon`).
 * An explicit map keeps the bundle small; unknown names fall back to Briefcase.
 */
const ICONS: Record<string, LucideIcon> = {
  BarChart3, Briefcase, Building2, CalendarCheck, Code2, Globe, GraduationCap, Headphones,
  HeartPulse, House, IndianRupee, Landmark, Megaphone, Palette, Sprout, TrendingUp, Truck, Users, Wrench,
};

export function iconFor(name: string | null | undefined): LucideIcon {
  return (name && ICONS[name]) || Briefcase;
}
