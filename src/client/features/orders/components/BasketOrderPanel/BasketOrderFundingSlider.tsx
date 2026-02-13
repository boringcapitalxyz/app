import { useEffect, useRef, useState } from 'react'

const SLIDER_STEPS = 10_000n
const SLIDER_STEPS_NUMBER = Number(SLIDER_STEPS)
const SLIDER_THUMB_SIZE = 10

function toSliderValue(
  valueBaseCanonical: bigint,
  maxBaseCanonical: bigint,
): number {
  if (maxBaseCanonical <= 0n || valueBaseCanonical <= 0n) return 0
  if (valueBaseCanonical >= maxBaseCanonical) return SLIDER_STEPS_NUMBER
  return Number((valueBaseCanonical * SLIDER_STEPS) / maxBaseCanonical)
}

function fromSliderValue(
  sliderValue: number,
  maxBaseCanonical: bigint,
): bigint {
  if (maxBaseCanonical <= 0n) return 0n
  if (sliderValue <= 0) return 0n
  if (sliderValue >= SLIDER_STEPS_NUMBER) return maxBaseCanonical
  return (maxBaseCanonical * BigInt(sliderValue)) / SLIDER_STEPS
}

function toStopOffsetPercent(
  valueBaseCanonical: bigint,
  maxBaseCanonical: bigint,
): number {
  if (maxBaseCanonical <= 0n) return 0
  const sliderValue = toSliderValue(valueBaseCanonical, maxBaseCanonical)
  return (sliderValue / SLIDER_STEPS_NUMBER) * 100
}

export type BasketOrderFundingSliderStop = {
  key: string
  amountBaseCanonical: bigint
  label: string
}

export function BasketOrderFundingSlider({
  requestedBaseCanonical,
  sliderMaxBaseCanonical,
  sliderStops,
  controlDisabled,
  sliderValueText,
  onApplyBaseCanonical,
}: {
  requestedBaseCanonical: bigint | null
  sliderMaxBaseCanonical: bigint
  sliderStops: Array<BasketOrderFundingSliderStop>
  controlDisabled: boolean
  sliderValueText: string
  onApplyBaseCanonical: (amountBaseCanonical: bigint) => void
}) {
  const [sliderTrackWidth, setSliderTrackWidth] = useState(0)
  const sliderTrackRef = useRef<HTMLDivElement>(null)

  const sliderValue =
    requestedBaseCanonical === null
      ? 0
      : toSliderValue(requestedBaseCanonical, sliderMaxBaseCanonical)

  useEffect(() => {
    const trackNode = sliderTrackRef.current
    if (!trackNode) return

    const updateTrackWidth = () => {
      const { width } = trackNode.getBoundingClientRect()
      setSliderTrackWidth(width)
    }

    updateTrackWidth()
    const resizeObserver = new ResizeObserver(() => {
      updateTrackWidth()
    })
    resizeObserver.observe(trackNode)
    return () => resizeObserver.disconnect()
  }, [])

  const getStopLeft = (amountBaseCanonical: bigint) => {
    const stopOffsetPercent = toStopOffsetPercent(
      amountBaseCanonical,
      sliderMaxBaseCanonical,
    )

    if (sliderTrackWidth <= 0) return `${stopOffsetPercent}%`

    return `${((sliderTrackWidth - SLIDER_THUMB_SIZE) * stopOffsetPercent) / 100}px`
  }

  return (
    <div className="relative h-6">
      <div
        ref={sliderTrackRef}
        className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-muted"
        aria-hidden="true"
      />
      <div
        className="absolute inset-x-0 top-1/2 z-0 -translate-y-1/2"
        role="group"
        aria-label="Funding preset snap points"
      >
        {sliderStops.map((stop) => {
          const isStopSelected =
            requestedBaseCanonical !== null &&
            requestedBaseCanonical === stop.amountBaseCanonical

          return (
            <button
              key={stop.key}
              type="button"
              className={[
                'absolute h-[10px] w-[10px] -translate-y-1/2 border focus:outline-none focus-visible:outline-none',
                isStopSelected ? 'border-ink bg-ink' : 'border-muted bg-paper',
                controlDisabled
                  ? 'cursor-not-allowed opacity-40'
                  : 'cursor-pointer',
              ].join(' ')}
              style={{
                left: getStopLeft(stop.amountBaseCanonical),
                top: '50%',
              }}
              onClick={() => onApplyBaseCanonical(stop.amountBaseCanonical)}
              title={stop.label}
              aria-label={stop.label}
              disabled={controlDisabled}
            />
          )
        })}
      </div>
      <input
        type="range"
        min={0}
        max={SLIDER_STEPS_NUMBER}
        step={1}
        value={sliderValue}
        disabled={controlDisabled}
        onChange={(e) => {
          if (controlDisabled) return
          const nextSliderValue = Number.parseInt(e.target.value, 10)
          if (!Number.isFinite(nextSliderValue)) return
          onApplyBaseCanonical(
            fromSliderValue(nextSliderValue, sliderMaxBaseCanonical),
          )
        }}
        aria-label="Funding amount slider"
        aria-valuetext={sliderValueText}
        className={[
          'relative z-10 h-6 w-full cursor-pointer appearance-none bg-transparent',
          'focus:outline-none focus-visible:outline-none',
          'disabled:cursor-not-allowed disabled:opacity-40',
          '[&::-webkit-slider-runnable-track]:h-px [&::-webkit-slider-runnable-track]:bg-transparent',
          '[&::-moz-range-track]:h-px [&::-moz-range-track]:border-0 [&::-moz-range-track]:bg-transparent',
          '[&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:h-[10px] [&::-webkit-slider-thumb]:w-[10px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-ink [&::-webkit-slider-thumb]:bg-ink',
          '[&::-moz-range-thumb]:h-[10px] [&::-moz-range-thumb]:w-[10px] [&::-moz-range-thumb]:rounded-none [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-ink [&::-moz-range-thumb]:bg-ink',
        ].join(' ')}
      />
    </div>
  )
}
