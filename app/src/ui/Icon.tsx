import type { LucideIcon } from 'lucide-react-native';
// One file per icon: the package index would add every icon to the app.
import Accessibility from 'lucide-react-native/icons/accessibility';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import Banknote from 'lucide-react-native/icons/banknote';
import BookOpen from 'lucide-react-native/icons/book-open';
import Calendar from 'lucide-react-native/icons/calendar';
import CarFront from 'lucide-react-native/icons/car-front';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import Church from 'lucide-react-native/icons/church';
import CircleQuestionMark from 'lucide-react-native/icons/circle-question-mark';
import Clock from 'lucide-react-native/icons/clock';
import Delete from 'lucide-react-native/icons/delete';
import Dog from 'lucide-react-native/icons/dog';
import Copy from 'lucide-react-native/icons/copy';
import DoorOpen from 'lucide-react-native/icons/door-open';
import EyeOff from 'lucide-react-native/icons/eye-off';
import FastForward from 'lucide-react-native/icons/fast-forward';
import Flag from 'lucide-react-native/icons/flag';
import Footprints from 'lucide-react-native/icons/footprints';
import Hospital from 'lucide-react-native/icons/hospital';
import House from 'lucide-react-native/icons/house';
import Landmark from 'lucide-react-native/icons/landmark';
import Languages from 'lucide-react-native/icons/languages';
import List from 'lucide-react-native/icons/list';
import LocateFixed from 'lucide-react-native/icons/locate-fixed';
import MapPin from 'lucide-react-native/icons/map-pin';
import MessageSquare from 'lucide-react-native/icons/message-square';
import Minus from 'lucide-react-native/icons/minus';
import Navigation from 'lucide-react-native/icons/navigation';
import Pencil from 'lucide-react-native/icons/pencil';
import Phone from 'lucide-react-native/icons/phone';
import Plane from 'lucide-react-native/icons/plane';
import Plus from 'lucide-react-native/icons/plus';
import ReceiptText from 'lucide-react-native/icons/receipt-text';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import Scale from 'lucide-react-native/icons/scale';
import Search from 'lucide-react-native/icons/search';
import Send from 'lucide-react-native/icons/send';
import ShoppingCart from 'lucide-react-native/icons/shopping-cart';
import Star from 'lucide-react-native/icons/star';
import Ticket from 'lucide-react-native/icons/ticket';
import Trash2 from 'lucide-react-native/icons/trash-2';
import User from 'lucide-react-native/icons/user';
import UserPlus from 'lucide-react-native/icons/user-plus';
import Users from 'lucide-react-native/icons/users';
import Utensils from 'lucide-react-native/icons/utensils';
import X from 'lucide-react-native/icons/x';
import { useTheme } from './theme';
import type { Colors } from './tokens';

const ICONS = {
  home: House,
  medical: Hospital,
  shop: ShoppingCart,
  airport: Plane,
  fun: Ticket,
  food: Utensils,
  worship: Church,
  pin: MapPin,
  star: Star,
  search: Search,
  back: ArrowLeft,
  next: ChevronRight,
  down: ChevronDown,
  up: ChevronUp,
  check: Check,
  close: X,
  plus: Plus,
  minus: Minus,
  edit: Pencil,
  trash: Trash2,
  erase: Delete,
  phone: Phone,
  message: MessageSquare,
  help: CircleQuestionMark,
  car: CarFront,
  user: User,
  people: Users,
  invite: UserPlus,
  send: Send,
  copy: Copy,
  clock: Clock,
  calendar: Calendar,
  wheelchair: Accessibility,
  walker: Footprints,
  door: DoorOpen,
  animal: Dog,
  receipt: ReceiptText,
  money: Banknote,
  language: Languages,
  decide: Scale,
  navigate: Navigation,
  locate: LocateFixed,
  flag: Flag,
  book: BookOpen,
  skip: FastForward,
  refresh: RefreshCw,
  list: List,
  hide: EyeOff,
  community: Landmark,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export interface IconProps { name: IconName; size?: number; color?: keyof Colors; stroke?: number; top?: number }

/** Always next to a word, so it is hidden from screen readers. */
export function Icon({ name, size = 28, color = 'ink', stroke = 2.4, top = 0 }: IconProps) {
  const { c, textScale } = useTheme();
  const Glyph = ICONS[name];
  return <Glyph size={size * Math.min(1.5, textScale)} color={c[color]} strokeWidth={stroke} style={{ flexShrink: 0, marginTop: top }} aria-hidden />;
}
