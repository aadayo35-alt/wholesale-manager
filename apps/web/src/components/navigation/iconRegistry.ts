/**
 * Icon registry for the navigation model.
 *
 * The shared constants package stores icon names as strings (so the server can
 * stay framework agnostic); this module maps them to React components.
 */
import {
  BarChart3,
  Banknote,
  BookOpen,
  Boxes,
  Factory,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Truck,
  Boxes,
  Users,
  Factory,
  BarChart3,
  Settings,
  Banknote,
  BookOpen,
};

export function getNavigationIcon(name: string): LucideIcon {
  return ICONS[name] ?? LayoutDashboard;
}
