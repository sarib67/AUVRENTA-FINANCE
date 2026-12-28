import React, {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  computeDropdownMenuPosition,
  findFirstEnabledOptionIndex,
  findLastEnabledOptionIndex,
  findNextEnabledOptionIndex,
  findTypeaheadOptionIndex,
  type AppSelectOption,
  type DropdownMenuPosition,
} from '../utils/selectOptions';

export interface AppSelectChangeEvent {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
}

export interface AppSelectProps {
  id?: string;
  name?: string;
  value?: string | number;
  onChange?: (event: AppSelectChangeEvent) => void;
  onBlur?: () => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  menuClassName?: string;
  placeholder?: string;
  hideChevron?: boolean;
  options?: AppSelectOption[];
  children?: React.ReactNode;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  'data-testid'?: string;
  title?: string;
}

function extractTextFromNode(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromNode).join('');
  if (isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromNode(node.props.children);
  }
  return '';
}

function parseOptionsFromChildren(children: React.ReactNode): AppSelectOption[] {
  const result: AppSelectOption[] = [];

  const visit = (nodes: React.ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;

      if (child.type === Fragment) {
        visit((child.props as { children?: React.ReactNode }).children);
        return;
      }

      if (child.type === 'optgroup') {
        visit((child.props as { children?: React.ReactNode }).children);
        return;
      }

      if (child.type === 'option') {
        const props = child.props as {
          value?: string | number;
          disabled?: boolean;
          children?: React.ReactNode;
        };
        const label = extractTextFromNode(props.children).trim();
        const rawVal = props.value !== undefined ? String(props.value) : label;
        result.push({
          value: rawVal,
          label: label || rawVal,
          disabled: Boolean(props.disabled),
        });
        return;
      }

      if ((child.props as { children?: React.ReactNode })?.children) {
        visit((child.props as { children?: React.ReactNode }).children);
      }
    });
  };

  visit(children);
  return result;
}

export function AppSelect({
  id,
  name,
  value,
  onChange,
  onBlur,
  disabled = false,
  className = '',
  menuClassName = '',
  placeholder = 'Select an option',
  hideChevron = false,
  options: explicitOptions,
  children,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  'data-testid': dataTestId,
  title,
}: AppSelectProps) {
  const generatedId = useId();
  const triggerId = id || `app-select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const parsedOptions = useMemo(
    () => (explicitOptions ? explicitOptions : parseOptionsFromChildren(children)),
    [explicitOptions, children]
  );

  const normalizedValue = value !== undefined && value !== null ? String(value) : '';
  const selectedIndex = useMemo(
    () => parsedOptions.findIndex((opt) => opt.value === normalizedValue),
    [parsedOptions, normalizedValue]
  );
  const selectedOption = selectedIndex >= 0 ? parsedOptions[selectedIndex] : null;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    selectedIndex >= 0 ? selectedIndex : findFirstEnabledOptionIndex(parsedOptions)
  );
  const [menuPosition, setMenuPosition] = useState<DropdownMenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({
    buffer: '',
    timer: null,
  });

  const updateMenuPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    setMenuPosition(
      computeDropdownMenuPosition({
        triggerRect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          width: rect.width,
        },
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        optionCount: parsedOptions.length,
      })
    );
  }, [parsedOptions.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updateMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
      onBlur?.();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onBlur]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = optionRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  useEffect(() => {
    return () => {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer);
      }
    };
  }, []);

  const commitSelection = useCallback(
    (opt: AppSelectOption) => {
      if (opt.disabled || disabled) return;
      if (opt.value !== normalizedValue) {
        onChange?.({
          target: { value: opt.value, name },
          currentTarget: { value: opt.value, name },
        });
      }
      setOpen(false);
      triggerRef.current?.focus();
    },
    [disabled, name, normalizedValue, onChange]
  );

  const openMenu = useCallback(
    (preferredIndex?: number) => {
      if (disabled || parsedOptions.length === 0) return;
      const initialIdx =
        preferredIndex !== undefined
          ? preferredIndex
          : selectedIndex >= 0 && !parsedOptions[selectedIndex]?.disabled
            ? selectedIndex
            : findFirstEnabledOptionIndex(parsedOptions);
      setActiveIndex(initialIdx);
      setOpen(true);
    },
    [disabled, parsedOptions, selectedIndex]
  );

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        openMenu(
          selectedIndex >= 0
            ? selectedIndex
            : findFirstEnabledOptionIndex(parsedOptions)
        );
      } else {
        setActiveIndex((prev) => findNextEnabledOptionIndex(parsedOptions, prev, 1));
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        openMenu(
          selectedIndex >= 0
            ? selectedIndex
            : findLastEnabledOptionIndex(parsedOptions)
        );
      } else {
        setActiveIndex((prev) => findNextEnabledOptionIndex(parsedOptions, prev, -1));
      }
      return;
    }

    if (e.key === 'Home' && open) {
      e.preventDefault();
      setActiveIndex(findFirstEnabledOptionIndex(parsedOptions));
      return;
    }

    if (e.key === 'End' && open) {
      e.preventDefault();
      setActiveIndex(findLastEnabledOptionIndex(parsedOptions));
      return;
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && parsedOptions[activeIndex]) {
        commitSelection(parsedOptions[activeIndex]);
      } else {
        setOpen(false);
      }
      return;
    }

    if (e.key === 'Tab' && open) {
      setOpen(false);
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (typeaheadRef.current.timer !== null) {
        window.clearTimeout(typeaheadRef.current.timer);
      }
      typeaheadRef.current.buffer += e.key.toLowerCase();
      typeaheadRef.current.timer = window.setTimeout(() => {
        typeaheadRef.current.buffer = '';
      }, 550);

      const matchIdx = findTypeaheadOptionIndex(
        parsedOptions,
        typeaheadRef.current.buffer,
        open ? activeIndex : selectedIndex
      );
      if (matchIdx >= 0) {
        if (open) {
          setActiveIndex(matchIdx);
        } else {
          commitSelection(parsedOptions[matchIdx]);
        }
      }
    }
  };

  // Preserve custom color/radius/padding classes passed by callers while replacing OS select chrome
  const triggerClasses = [
    'inline-flex items-center justify-between gap-2 text-left cursor-pointer select-none transition-all duration-150',
    'disabled:opacity-50 disabled:cursor-not-allowed',
    'hover:border-[#8E744B]/70 dark:hover:border-[#B69B70]/70',
    'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8E744B]/45 dark:focus-visible:ring-[#B69B70]/50 focus-visible:border-[#8E744B] dark:focus-visible:border-[#B69B70]',
    open ? 'border-[#8E744B] dark:border-[#B69B70] ring-2 ring-[#8E744B]/20 dark:ring-[#B69B70]/25' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      {name ? <input type="hidden" name={name} value={normalizedValue} /> : null}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        data-testid={dataTestId}
        title={title}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={triggerClasses}
      >
        <span className={`min-w-0 truncate ${selectedOption ? '' : 'text-[#636363] dark:text-[#A3A3A3]'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        {!hideChevron && (
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 text-[#636363] dark:text-[#A3A3A3] transition-transform duration-150 ${
              open ? 'rotate-180 text-[#8E744B] dark:text-[#B69B70]' : ''
            }`}
            aria-hidden="true"
          />
        )}
      </button>

      {open &&
        menuPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || 'Options'}
            data-testid={dataTestId ? `${dataTestId}-menu` : undefined}
            style={{
              position: 'fixed',
              top: menuPosition.top,
              left: menuPosition.left,
              width: menuPosition.width,
              maxHeight: menuPosition.maxHeight,
            }}
            className={`z-[1300] overflow-y-auto rounded-[16px] bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] p-1.5 shadow-[0_18px_44px_-12px_rgba(17,17,17,0.2)] dark:shadow-[0_22px_50px_-12px_rgba(0,0,0,0.75)] text-[#171717] dark:text-[#F5F5F5] ${menuClassName}`}
          >
            {parsedOptions.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[#636363] dark:text-[#A3A3A3]">
                No options available
              </div>
            ) : (
              parsedOptions.map((opt, idx) => {
                const isSelected = opt.value === normalizedValue;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onMouseDown={(e) => {
                      // Prevent trigger blur before option click executes
                      e.preventDefault();
                    }}
                    onClick={() => commitSelection(opt)}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] transition-colors ${
                      opt.disabled
                        ? 'opacity-45 cursor-not-allowed text-[#858585]'
                        : isSelected
                          ? 'bg-[#171717]/[0.06] dark:bg-[#B69B70]/16 font-semibold text-[#171717] dark:text-[#F5F5F5]'
                          : isHighlighted
                            ? 'bg-[#F5F5F3] dark:bg-[#252525] text-[#171717] dark:text-[#F5F5F5]'
                            : 'text-[#171717] dark:text-[#E5E5E5] hover:bg-[#F5F5F3] dark:hover:bg-[#252525]'
                    }`}
                  >
                    <span className="min-w-0 truncate">{opt.label}</span>
                    {isSelected && (
                      <Check
                        className="w-3.5 h-3.5 shrink-0 text-[#8E744B] dark:text-[#B69B70]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
}
