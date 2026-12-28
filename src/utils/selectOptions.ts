export interface AppSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface DropdownMenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function findNextEnabledOptionIndex(
  options: AppSelectOption[],
  currentIndex: number,
  direction: 1 | -1
): number {
  if (options.length === 0) return -1;
  const enabledCount = options.filter((o) => !o.disabled).length;
  if (enabledCount === 0) return -1;

  let idx = currentIndex;
  for (let step = 0; step < options.length; step++) {
    if (idx < 0 || idx >= options.length) {
      idx = direction === 1 ? 0 : options.length - 1;
    } else {
      idx = (idx + direction + options.length) % options.length;
    }
    if (!options[idx].disabled) {
      return idx;
    }
  }
  return -1;
}

export function findFirstEnabledOptionIndex(options: AppSelectOption[]): number {
  return options.findIndex((o) => !o.disabled);
}

export function findLastEnabledOptionIndex(options: AppSelectOption[]): number {
  for (let i = options.length - 1; i >= 0; i--) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

export function findTypeaheadOptionIndex(
  options: AppSelectOption[],
  query: string,
  startAfterIndex: number
): number {
  const q = query.trim().toLowerCase();
  if (!q || options.length === 0) return -1;
  const len = options.length;
  for (let offset = 1; offset <= len; offset++) {
    const idx = (Math.max(-1, startAfterIndex) + offset) % len;
    const opt = options[idx];
    if (!opt.disabled && opt.label.trim().toLowerCase().startsWith(q)) {
      return idx;
    }
  }
  return -1;
}

export function computeDropdownMenuPosition(params: {
  triggerRect: { top: number; bottom: number; left: number; width: number };
  viewport: { width: number; height: number };
  optionCount: number;
  estimatedRowHeight?: number;
  preferredMaxHeight?: number;
  minMenuWidth?: number;
  gap?: number;
  margin?: number;
}): DropdownMenuPosition {
  const {
    triggerRect,
    viewport,
    optionCount,
    estimatedRowHeight = 36,
    preferredMaxHeight = 280,
    minMenuWidth = 168,
    gap = 6,
    margin = 10,
  } = params;

  const estimatedContentHeight = Math.max(48, Math.min(preferredMaxHeight, optionCount * estimatedRowHeight + 14));
  const spaceBelow = Math.max(0, viewport.height - triggerRect.bottom - gap - margin);
  const spaceAbove = Math.max(0, triggerRect.top - gap - margin);

  const openUpward = spaceBelow < Math.min(180, estimatedContentHeight) && spaceAbove > spaceBelow;
  const availableHeight = openUpward ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(120, Math.min(preferredMaxHeight, availableHeight));
  const renderedHeight = Math.min(estimatedContentHeight, maxHeight);

  const maxAllowedWidth = Math.max(140, viewport.width - margin * 2);
  const width = Math.min(maxAllowedWidth, Math.max(triggerRect.width, minMenuWidth));
  const left = Math.max(margin, Math.min(triggerRect.left, viewport.width - width - margin));
  const top = openUpward
    ? Math.max(margin, triggerRect.top - gap - renderedHeight)
    : Math.min(viewport.height - margin - renderedHeight, triggerRect.bottom + gap);

  return {
    top: Math.round(top),
    left: Math.round(left),
    width: Math.round(width),
    maxHeight: Math.round(maxHeight),
    placement: openUpward ? 'top' : 'bottom',
  };
}
