// Icon (T221; docs/design/README.md "Iconography"): Lucide line icons (ISC licence), 24 pt with a
// 2 pt stroke. Icons sit beside words, never instead of them, and are hidden from screen readers.
import {
  Check,
  ChevronLeft,
  CircleAlert,
  CircleCheck,
  Download,
  Lightbulb,
  Lock,
  Play,
  Settings,
  Sparkles,
  Trash2,
  Trophy,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useTheme, type ColorToken } from './theme.tsx';

const ICONS = {
  check: Check,
  close: X,
  alert: CircleAlert,
  lock: Lock,
  play: Play,
  settings: Settings,
  trophy: Trophy,
  back: ChevronLeft,
  new: Sparkles,
  tip: Lightbulb,
  download: Download,
  delete: Trash2,
  offline: CircleCheck,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  color = 'text',
  size,
  testID,
}: {
  name: IconName;
  color?: ColorToken;
  size?: number;
  testID?: string;
}) {
  const theme = useTheme();
  const Glyph = ICONS[name];
  return (
    <Glyph
      testID={testID}
      color={theme.color[color]}
      size={size ?? theme.size.icon}
      strokeWidth={2}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
