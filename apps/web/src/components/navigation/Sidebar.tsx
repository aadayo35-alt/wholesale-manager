/**
 * Fixed desktop sidebar navigation.
 */
import { NavLink } from 'react-router-dom';
import { NAVIGATION, type NavigationItem } from '@wholesale/constants';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/cn';
import { getNavigationIcon } from './iconRegistry';
import { Brand } from './Brand';

const GROUP_LABELS: Record<NavigationItem['group'], string> = {
  main: 'Overview',
  management: 'Management',
  system: 'System',
};

interface SidebarProps {
  shopName: string | null;
  onNavigate?: () => void;
  className?: string;
}

export function Sidebar({ shopName, onNavigate, className }: SidebarProps) {
  const { user } = useAuth();
  const groups: NavigationItem['group'][] = ['main', 'management', 'system'];

  // An item that is limited to certain roles is only shown to those roles.
  const visible = (item: NavigationItem): boolean =>
    !item.roles || (user ? item.roles.includes(user.role) : false);

  return (
    <aside className={cn('flex h-full flex-col bg-navy-900', className)}>
      <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-4">
        <Brand shopName={shopName} inverted size="sm" />
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {groups.map((group) => {
          const items = NAVIGATION.filter((item) => item.group === group && visible(item));
          if (items.length === 0) return null;

          return (
            <div key={group}>
              <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-navy-300">
                {GROUP_LABELS[group]}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = getNavigationIcon(item.icon);
                  return (
                    <li key={item.key}>
                      <NavLink
                        to={item.path}
                        end={item.path === '/'}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                            isActive
                              ? 'bg-white/10 text-white'
                              : 'text-navy-200 hover:bg-white/5 hover:text-white',
                          )
                        }
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-white/10 px-5 py-4">
        <p className="text-[11px] text-navy-300">Running locally on your shop network</p>
      </div>
    </aside>
  );
}
