// The step card: the step number, one short sentence, a picture, progress, and
// "Start this step over". Shown in the workspace and in the drawing screen while a
// lesson (or a teacher's instructions) is open. Quiet: no sound, just a small "Nice!".
import { useState } from 'preact/hooks';
import { CheckCircleIcon, MinusIcon, PlusIcon, PrintIcon } from '../components/Icons';
import { formatLength, MM_PER_INCH, QUARTER_INCH_MM } from '../model/units';
import type { Unit } from '../state/settings';
import { currentStep, guideTitle, stepsOf } from './guide';
import { fillUnits } from './guideData';
import { StepIcon } from './StepIcon';
import type { Guide } from './types';

interface Props {
  guide: Guide;
  unit: Unit;
  /** A step was just finished: show "Nice!" for a moment. */
  nice: boolean;
  /** Smaller, for the header of the drawing screen. */
  compact?: boolean;
  /** "Start this step over" can do something. */
  canStartOver: boolean;
  onStartOver: () => void;
  onConfirm: (measuredMm?: number) => void;
  onSkip: () => void;
  onPrint?: () => void;
}

const MIN_MEASURE = QUARTER_INCH_MM;
const MAX_MEASURE = 12 * MM_PER_INCH;

export function StepCard({
  guide,
  unit,
  nice,
  compact,
  canStartOver,
  onStartOver,
  onConfirm,
  onSkip,
  onPrint,
}: Props) {
  const steps = stepsOf(guide);
  const total = steps.length;
  const step = currentStep(guide);
  const [measure, setMeasure] = useState(guide.measuredMm ?? (unit === 'in' ? 19.05 : 19));

  if (guide.done || !step) {
    return (
      <section
        class={`step-card done${compact ? ' compact' : ''}`}
        data-testid="step-card"
        aria-live="polite"
      >
        <div class="step-head">
          <StepIcon id="star" size={compact ? 36 : 48} />
          <div class="step-words">
            <strong data-testid="step-title">You did it!</strong>
            <span data-testid="step-text">
              {guide.kind === 'lesson'
                ? `Your ${guideTitle(guide).toLowerCase()} is ready. Print it!`
                : 'All the steps are done. Great work!'}
            </span>
          </div>
        </div>
        {onPrint && (
          <div class="step-buttons">
            <button
              type="button"
              class="step-btn primary"
              data-testid="step-print"
              onClick={onPrint}
            >
              <PrintIcon size={24} /> Print
            </button>
          </div>
        )}
      </section>
    );
  }

  const stepBy = (dir: 1 | -1) =>
    setMeasure((m) => {
      const next =
        unit === 'in' ? Math.round(m / QUARTER_INCH_MM + dir) * QUARTER_INCH_MM : m + dir;
      return Math.max(MIN_MEASURE, Math.min(next, unit === 'in' ? MAX_MEASURE : 300));
    });

  const text = fillUnits(step.text, unit);
  const manual = step.check.type === 'confirm' || step.check.type === 'measure';
  const last = guide.step >= total - 1;

  return (
    <section
      class={`step-card${compact ? ' compact' : ''}`}
      data-testid="step-card"
      aria-live="polite"
    >
      {nice && (
        <div class="step-nice" data-testid="step-nice" role="status">
          <CheckCircleIcon size={26} /> Nice!
        </div>
      )}
      <div class="step-head">
        <span class="step-num" data-testid="step-num">
          {guide.step + 1}
        </span>
        <div class="step-words">
          <strong data-testid="step-title">{step.title ?? text}</strong>
          {step.title && <span data-testid="step-text">{text}</span>}
        </div>
        {step.icon && !compact && (
          <span class="step-pic">
            <StepIcon id={step.icon} />
          </span>
        )}
      </div>

      {step.check.type === 'measure' && (
        <div class="step-measure" data-testid="step-measure">
          <button
            type="button"
            class="stepper"
            aria-label="Smaller"
            data-testid="measure-minus"
            onClick={() => stepBy(-1)}
          >
            <MinusIcon size={24} />
          </button>
          <output data-testid="measure-value">{formatLength(measure, unit, 'kid')}</output>
          <button
            type="button"
            class="stepper"
            aria-label="Bigger"
            data-testid="measure-plus"
            onClick={() => stepBy(1)}
          >
            <PlusIcon size={24} />
          </button>
        </div>
      )}

      <div class="step-foot">
        <div
          class="step-dots"
          role="img"
          aria-label={`Step ${guide.step + 1} of ${total}`}
          data-testid="step-progress"
        >
          {steps.map((_s, i) => (
            <i key={i} class={i < guide.step ? 'on' : i === guide.step ? 'now' : ''} />
          ))}
        </div>
        <div class="step-buttons">
          {manual && (
            <button
              type="button"
              class="step-btn primary"
              data-testid="step-confirm"
              onClick={() => onConfirm(step.check.type === 'measure' ? measure : undefined)}
            >
              {step.check.type === 'measure' ? 'Done measuring' : 'I did it'}
            </button>
          )}
          {!compact && (
            <button
              type="button"
              class="step-btn"
              data-testid="step-over"
              disabled={!canStartOver}
              onClick={onStartOver}
            >
              Start this step over
            </button>
          )}
          {!last && !compact && (
            <button type="button" class="step-btn" data-testid="step-skip" onClick={onSkip}>
              Skip
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
