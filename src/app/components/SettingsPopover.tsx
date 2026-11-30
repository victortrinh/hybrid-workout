import { Button, Checkbox, CheckboxGroup, DialogTrigger, Label, Link, Popover, Text } from 'react-aria-components'
import { EQUIPMENT, EQUIPMENT_LABEL, type Equipment } from '../../domain/equipment'
import {
  clock,
  speedFor,
  THRESHOLD_ADJUSTMENT_LIMIT,
  THRESHOLD_ADJUSTMENT_STEP,
  UNIT_LABEL,
  type SpeedUnit,
  type TrainingPaces,
} from '../../domain/paces'
import { MONTHS, type Settings, type Theme } from '../../domain/settings'
import { useCuesSetting, type CuesStatus } from '../useLockScreenCues'
import type { StartingPoint } from '../../domain/startingPoint'
import { ScenarioPicker } from './ScenarioPicker'
import { Segmented } from './Segmented'
import { StartingPointFields, type StartingFields } from './StartingPointFields'

/** The Starting point as Settings shows it: estimates to edit, or the real results that replaced them. */
export interface StartingPointEdit {
  fields: StartingFields
  onSave: (estimates: Omit<StartingPoint, 'updatedAt'>) => void
}

const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: Theme; label: string }[]

const UNIT_OPTIONS = (['kmh', 'mph'] as const).map((value) => ({ value, label: UNIT_LABEL[value] })) satisfies {
  value: SpeedUnit
  label: string
}[]

/** Toggle (DESIGN.md): paper with a 2px inset edge stroke; selected inverts to ink. */
const toggleClass =
  'grid min-h-11 cursor-pointer place-items-center rounded-sm text-[15px] font-bold shadow-[inset_0_0_0_2px_var(--edge)] data-focus-visible:outline-3 data-focus-visible:outline-offset-2 data-focus-visible:outline-link data-selected:bg-ink data-selected:text-paper data-selected:shadow-none'

/** A step button: the toggle's edge, greyed at the limit. */
const stepClass = `${toggleClass} data-disabled:cursor-default data-disabled:text-muted data-disabled:shadow-[inset_0_0_0_2px_var(--rule)]`

const linkClass =
  'inline-flex min-h-11 items-center text-[15px] font-bold text-link underline decoration-2 underline-offset-4 hover:decoration-[3px] data-focus-visible:outline-3 data-focus-visible:outline-offset-2 data-focus-visible:outline-link'

/**
 * Settings, from the athlete's initial on the field band: theme, treadmill
 * units, which months run on the treadmill, the Equipment profile, the
 * Threshold adjustment, the Starting point's estimates, lock-screen cues and
 * the data export. Every change applies at once, the estimates on Save.
 */
export function SettingsPopover({
  settings,
  onChange,
  startingPoint,
  paces,
}: {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  startingPoint: StartingPointEdit
  /** Today's Training paces, the Threshold adjustment already in them; null while runs go by RPE. */
  paces: TrainingPaces | null
}) {
  const indoorMonths = MONTHS.filter((_, i) => settings.environmentByMonth[i] === 'indoor')

  return (
    <DialogTrigger>
      <Button
        aria-label="Settings"
        className="grid size-11 cursor-pointer place-items-center rounded-full bg-on-cobalt font-extrabold text-cobalt data-focus-visible:outline-3 data-focus-visible:outline-offset-2 data-focus-visible:outline-on-cobalt"
      >
        V
      </Button>
      {/* With no Dialog inside, the Popover is the dialog, its hidden Dismiss buttons included. */}
      <Popover
        aria-label="Settings"
        placement="bottom end"
        offset={8}
        className="popover-drop w-[264px] overflow-y-auto rounded-sm border-2 border-ink bg-paper p-[14px] text-ink shadow-[0_10px_30px_rgba(0,0,0,.18)] outline-none"
      >
        <div className="grid gap-3">
          {import.meta.env.VITE_API === 'mock' && <ScenarioPicker />}
          <Segmented
            label="Theme"
            value={settings.theme}
            options={THEME_OPTIONS}
            onChange={(theme) => onChange({ theme })}
          />
          <Segmented
            label="Treadmill units"
            value={settings.unit}
            options={UNIT_OPTIONS}
            onChange={(unit) => onChange({ unit })}
          />
          <CheckboxGroup
            value={indoorMonths}
            onChange={(months) =>
              onChange({ environmentByMonth: MONTHS.map((m) => (months.includes(m) ? 'indoor' : 'outdoor')) })
            }
            className="grid gap-2"
          >
            <Label className="text-[18px] font-bold">Treadmill months</Label>
            <div className="grid grid-cols-4 gap-1.5">
              {MONTHS.map((month) => (
                <Checkbox key={month} value={month} className={toggleClass}>
                  {month}
                </Checkbox>
              ))}
            </div>
            <Text slot="description" className="text-[12px] text-muted">
              Runs in these months are Indoor, as treadmill speed and incline. The rest are Outdoor, as pace per km.
            </Text>
          </CheckboxGroup>
          <CheckboxGroup
            value={settings.equipment}
            onChange={(equipment) => onChange({ equipment: equipment as Equipment[] })}
            className="grid gap-2"
          >
            <Label className="text-[18px] font-bold">Equipment</Label>
            <div className="grid gap-1.5">
              {EQUIPMENT.map((item) => (
                <Checkbox key={item} value={item} className={`${toggleClass} px-3`}>
                  {EQUIPMENT_LABEL[item]}
                </Checkbox>
              ))}
            </div>
            <Text slot="description" className="text-[12px] text-muted">
              What your gym has. Anything missing gets a Substitution: dumbbell calf raises for the machines, sprints
              for the jumps.
            </Text>
          </CheckboxGroup>
          <ThresholdAdjustment
            paces={paces}
            unit={settings.unit}
            faster={settings.thresholdFaster}
            onChange={(thresholdFaster) => onChange({ thresholdFaster })}
          />
          <div className="grid gap-1 border-t border-rule pt-3">
            <span className="text-[18px] font-bold">Starting point</span>
            <Text className="text-[12px] text-muted">
              Estimates until a real result replaces each: a Compromised run test, or that lift calibrated. The split is yours to change after a test too.
            </Text>
            <StartingPointFields
              fields={startingPoint.fields}
              onSave={startingPoint.onSave}
              saveLabel="Save estimates"
              compact
            />
          </div>
          <LockScreenCues />
          <div className="grid gap-1 border-t border-rule pt-3">
            <span className="text-[18px] font-bold">Your data</span>
            <div className="flex gap-4">
              <Link {...exportLink('/api/export.json')} className={linkClass}>
                Export JSON
              </Link>
              <Link {...exportLink('/api/export.zip')} className={linkClass}>
                Export CSV
              </Link>
            </div>
            <Text className="text-[12px] text-muted">
              Everything synced, as one JSON file or a zip with a CSV per table.
            </Text>
          </div>
        </div>
      </Popover>
    </DialogTrigger>
  )
}

/** How far Threshold pace stands from the Program's: "10 s/km faster than the Program sets (4:52/km)". */
export function adjustmentWords(paces: TrainingPaces): string {
  const { thresholdFaster: faster } = paces
  if (faster === 0) return 'As the Program sets it: Race run pace less 15 s/km.'
  const programs = clock(paces.threshold + faster)
  return `${Math.abs(faster)} s/km ${faster > 0 ? 'faster' : 'slower'} than the Program sets (${programs}/km).`
}

/**
 * The Threshold adjustment: Threshold pace moved 5 s/km at a press, up to
 * 30 s/km either way, for when the Program's offset from Race run pace sits
 * wrong. Every Threshold run follows at once; the next Compromised run test
 * still moves the base under it.
 */
function ThresholdAdjustment({
  paces,
  unit,
  faster,
  onChange,
}: {
  paces: TrainingPaces | null
  unit: SpeedUnit
  faster: number
  onChange: (faster: number) => void
}) {
  const step = (by: number) => onChange(faster + by)
  return (
    <div role="group" aria-labelledby="threshold-adjustment" className="grid gap-2 border-t border-rule pt-3">
      <span id="threshold-adjustment" className="text-[18px] font-bold">
        Threshold pace
      </span>
      {paces ? (
        <>
          <p aria-live="polite" className="text-[15px] font-bold">
            {`${clock(paces.threshold)}/km · ${speedFor(paces.threshold, unit).toFixed(1)} ${UNIT_LABEL[unit]}`}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              onPress={() => step(-THRESHOLD_ADJUSTMENT_STEP)}
              isDisabled={faster <= -THRESHOLD_ADJUSTMENT_LIMIT}
              aria-label={`Threshold pace ${THRESHOLD_ADJUSTMENT_STEP} seconds per km slower`}
              className={stepClass}
            >
              Slower
            </Button>
            <Button
              onPress={() => step(THRESHOLD_ADJUSTMENT_STEP)}
              isDisabled={faster >= THRESHOLD_ADJUSTMENT_LIMIT}
              aria-label={`Threshold pace ${THRESHOLD_ADJUSTMENT_STEP} seconds per km faster`}
              className={stepClass}
            >
              Faster
            </Button>
          </div>
          <Text aria-live="polite" className="text-[12px] text-muted">
            {adjustmentWords(paces)} Race run and Easy pace stay as they are.
          </Text>
        </>
      ) : (
        <Text className="text-[12px] text-muted">
          Runs go by RPE until there are Training paces. Then you can move Threshold pace here.
        </Text>
      )}
    </div>
  )
}

const CUES_WORDS: Record<CuesStatus, string> = {
  checking: 'Checking this phone…',
  unsupported: 'Add Compromised to the Home Screen and open it from there: iPhone only sends notifications to installed apps.',
  blocked: 'Notifications are off for Compromised. Turn them on in iOS Settings → Notifications.',
  unavailable: 'Not set up on the server yet.',
  off: 'A buzz and a notification at every Block change and when rest is over, while the app is off screen.',
  on: 'On. A buzz and a notification at every Block change and when rest is over, while the app is off screen.',
  busy: 'One moment…',
  failed: 'That didn’t work. Try again with signal.',
}

/** Lock-screen cues (ADR-0006): this phone subscribed to push, or not. */
function LockScreenCues() {
  const { status, turnOn, turnOff } = useCuesSetting()
  const on = status === 'on'
  const can = on || status === 'off' || status === 'failed'
  return (
    <div className="grid gap-2 border-t border-rule pt-3">
      <span className="text-[18px] font-bold">Lock-screen cues</span>
      {can && (
        <Button onPress={on ? turnOff : turnOn} className={toggleClass}>
          {on ? 'Turn off' : 'Turn on'}
        </Button>
      )}
      <Text aria-live="polite" className="text-[12px] text-muted">
        {CUES_WORDS[status]}
      </Text>
    </div>
  )
}

/**
 * A download link; in mock mode, where Mock Service Worker doesn't see a
 * download navigation, a fetch saved as a file instead (src/mock/browser.ts).
 */
export function exportLink(href: string) {
  if (import.meta.env.VITE_API !== 'mock') return { href, download: true }
  return { onPress: () => void import('virtual:compromised-mock').then((mock) => mock.saveDownload(href)) }
}
