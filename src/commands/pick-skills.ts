import { styleText } from 'node:util';
import { MultiSelectPrompt, settings, wrapTextWithPrefix } from '@clack/core';
import {
  MULTISELECT_INSTRUCTIONS,
  S_BAR,
  formatInstructionFooter,
  isCancel,
  limitOptions,
  symbol,
  symbolBar,
} from '@clack/prompts';

/** An unticked skill. */
const EMPTY_BOX = '☐';

/** A ticked skill. */
const TICK = '✓';

/** One row in the picker. */
export interface PickOption {
  /** The value returned when this row is ticked. */
  readonly value: string;
  /** The text shown in the list. */
  readonly label: string;
}

/**
 * The rows that survive a search query, in order. An empty query keeps every
 * row. Matching is case-insensitive substring on the label, so a query can land
 * anywhere in a skill name.
 */
export function filterOptions(
  options: readonly PickOption[],
  query: string
): readonly PickOption[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return options;
  return options.filter((option) => option.label.toLowerCase().includes(needle));
}

/** True for the printable keystrokes that build the search query. */
function isQueryKey(name: string | undefined, char: string | undefined): boolean {
  const candidate = name && name.length === 1 ? name : char;
  return typeof candidate === 'string' && /^[a-z0-9._-]$/i.test(candidate);
}

/** Render one row. An unticked skill shows an empty box; a ticked one shows a green tick. */
function renderOption(label: string, ticked: boolean, focused: boolean): string {
  if (ticked) {
    const mark = styleText('green', TICK);
    return focused ? `${mark} ${label}` : `${mark} ${styleText('dim', label)}`;
  }
  const mark = styleText('dim', EMPTY_BOX);
  return focused ? `${mark} ${label}` : `${mark} ${styleText('dim', label)}`;
}

/**
 * Show a checkbox list you can also search, and return the values the user left ticked.
 *
 * This builds on clack's `MultiSelectPrompt` for keyboard handling — space toggles,
 * arrows move, enter confirms — and draws the list itself, because clack's own
 * multiselect hardcodes its checkbox symbols.
 *
 * Typing filters the shown list to the skills whose names match the query; the
 * ticked set (`prompt.value`) is kept separately from the shown rows
 * (`prompt.options`), so filtering never loses a selection. Backspace removes a
 * character. `a`/`i` (clack's select-all / invert) are disabled so those letters
 * type into the filter.
 *
 * Every box starts empty. The user ticks the skills they want.
 *
 * Returns null when the prompt was cancelled.
 */
export async function pickSkills(
  message: string,
  options: readonly PickOption[]
): Promise<string[] | null> {
  // The full set, so the submit line can name every ticked skill even when the
  // filter has narrowed the shown rows away.
  const everything = options;
  const state = { query: '' };

  const prompt = new MultiSelectPrompt({
    options,
    initialValues: [],
    required: false,
    render() {
      const withGuide = settings.withGuide;
      const ticked = this.value ?? [];
      const count = styleText('dim', ` (${ticked.length} selected)`);
      const title = wrapTextWithPrefix(
        process.stdout,
        `${message}${count}`,
        withGuide ? `${symbolBar(this.state)}  ` : '',
        `${symbol(this.state)}  `
      );
      const header = `${withGuide ? `${styleText('gray', S_BAR)}\n` : ''}${title}\n`;

      if (this.state === 'submit') {
        // Name the ticked skills from the full set, not the filtered view.
        const chosenSet = new Set(ticked);
        const chosen =
          everything
            .filter((option) => chosenSet.has(option.value))
            .map((option) => option.label)
            .join(styleText('dim', ', ')) || styleText('dim', 'none');
        return `${header}${wrapTextWithPrefix(
          process.stdout,
          chosen,
          withGuide ? `${styleText('gray', S_BAR)}  ` : ''
        )}`;
      }

      if (this.state === 'cancel') {
        return `${header}${styleText('gray', S_BAR)}`;
      }

      if (this.state === 'error') {
        return `${header}${styleText('yellow', this.error)}`;
      }

      const bar = withGuide ? `${styleText('cyan', S_BAR)}  ` : '';
      const instructions = formatInstructionFooter(
        process.stdout,
        MULTISELECT_INSTRUCTIONS,
        withGuide
      );

      // The rows, each after the bar; the reserved-line count grows by one while
      // the search line is drawn so the list still fits above the instructions.
      const rows = limitOptions({
        output: process.stdout,
        options: this.options,
        cursor: this.cursor,
        columnPadding: bar.length,
        rowPadding:
          header.split('\n').length + instructions.length + 1 + (state.query === '' ? 0 : 1),
        style: (option, focused) =>
          renderOption(option.label, ticked.includes(option.value), focused),
      }).join(`\n${bar}`);

      // The search line: live query and how many rows it matches. Only while filtering.
      const search =
        state.query === ''
          ? ''
          : `${bar}${styleText('dim', 'search:')} ${styleText('inverse', state.query)} ${styleText(
              'dim',
              `${this.options.length}/${everything.length}`
            )}\n`;

      const body =
        this.options.length === 0
          ? `${bar}${styleText('yellow', `no skills match "${state.query}"`)}`
          : `${bar}${rows}`;
      return `${header}${search}${body}\n${instructions.join('\n')}\n`;
    },
  });

  // `a` and `i` are clack's select-all / invert. A searchable list needs every
  // letter for the filter, so drop those two shortcuts. The constructor bound
  // them through `this.toggleAll`/`this.toggleInvert`, which resolve at call
  // time, so overriding on the instance takes effect.
  const mutable = prompt as unknown as {
    toggleAll: () => void;
    toggleInvert: () => void;
    options: readonly PickOption[];
    cursor: number;
  };
  mutable.toggleAll = () => {};
  mutable.toggleInvert = () => {};

  // Re-filter the shown rows and restart navigation at the top. No explicit
  // render: clack re-renders after every keypress, so the mutated rows are drawn.
  const applyFilter = (): void => {
    mutable.options = filterOptions(everything, state.query);
    mutable.cursor = 0;
  };

  prompt.on('key', (char: string | undefined, key: { readonly name?: string }) => {
    const name = key.name;
    if (name === 'backspace') {
      if (state.query !== '') {
        state.query = state.query.slice(0, -1);
        applyFilter();
      }
      return;
    }
    if (isQueryKey(name, char)) {
      state.query += (name && name.length === 1 ? name : char) ?? '';
      applyFilter();
    }
  });

  const result = await prompt.prompt();
  if (isCancel(result)) return null;
  return result ?? [];
}
