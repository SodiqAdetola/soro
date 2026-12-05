// Icon (T221; docs/design/README.md "Iconography"): Lucide line icons (ISC licence), 24 pt with a
// 2 pt stroke. Icons sit beside words, never instead of them, and are hidden from screen readers.
import { I18nManager } from 'react-native';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  Lightbulb,
  Lock,
  Mic,
  Circle,
  Square,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  Trophy,
  Volume2,
  MapPin,
  Layers,
  Flag,
  BookMarked,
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
  forward: ChevronRight,
  learn: BookOpen,
  new: Sparkles,
  tip: Lightbulb,
  download: Download,
  delete: Trash2,
  offline: CircleCheck,
  audio: Volume2,
  retry: RotateCcw,
  mic: Mic,
  stop: Square,
  notRecognised: Circle,
  scenario: MapPin,
  sectionReview: Layers,
  report: Flag,
  guidebook: BookMarked,
} satisfies Record<string, LucideIcon>;

/** Icons that point along the reading direction, so they mirror in a right-to-left layout. */
const DIRECTIONAL: ReadonlySet<string> = new Set(['back', 'forward']);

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
      style={
        DIRECTIONAL.has(name) && I18nManager.isRTL ? { transform: [{ scaleX: -1 }] } : undefined
      }
      strokeWidth={2}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
