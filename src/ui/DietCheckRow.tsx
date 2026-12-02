import { useNavigate } from 'react-router-dom';
import { fmtDateKey, isoToDateKey } from '@/domain/dates';
import { dietScore } from '@/domain/dietCheck';
import { Row } from './components/Card';
import { ChevronIcon } from './components/TopBar';
import { useSettings } from './hooks';

/** The diet check's way in on Food: the last score and when, or what a tap would do. */
export function DietCheckRow() {
  const nav = useNavigate();
  const settings = useSettings();
  if (!settings) return null;
  const check = settings.dietCheck;
  return (
    <Row
      onClick={() => nav('/food/diet')}
      title="Diet check"
      subtitle={check ? `${dietScore(check)} of 100 ≈ · checked ${fmtDateKey(isoToDateKey(check.at))}` : 'What your food is doing for your goal'}
      right={<ChevronIcon />}
      testId="diet-check-row"
    />
  );
}
