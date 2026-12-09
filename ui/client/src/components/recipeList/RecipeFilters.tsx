import {
  ActionIcon,
  Group,
  Input,
  MultiSelect,
  SegmentedControl,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconFilter,
  IconListDetails,
  IconSearch,
  IconSortAscending,
  IconSortDescending,
  IconX,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { IRecipe } from '../../util/Network';

export type Counts = Record<number, number>;

export interface ISort {
  key: keyof IRecipe;
  textKey: string;
}

export const sortOptions: ISort[] = [
  { key: 'date', textKey: 'sortDate' },
  { key: 'title', textKey: 'sortTitle' },
];

export function SearchInput(props: {
  value: string;
  onChange: (value: string) => void;
  inIngredients: boolean;
  onInIngredientsChange: (value: boolean) => void;
  size?: 'sm' | 'md';
}) {
  const [t] = useTranslation();
  return (
    <TextInput
      className="search-recipe"
      size={props.size}
      flex={1}
      miw={0}
      placeholder={t('searchRecipe')}
      value={props.value}
      onChange={(e) => props.onChange(e.currentTarget.value)}
      leftSection={<IconSearch size={16} />}
      rightSectionWidth={props.value ? 64 : 36}
      rightSection={
        <Group gap={0} wrap="nowrap">
          {props.value && (
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t('clearSearch')}
              onClick={() => props.onChange('')}
            >
              <IconX size={16} />
            </ActionIcon>
          )}
          <Tooltip
            label={
              props.inIngredients
                ? t('tooltipSearchInIngredients')
                : t('tooltipNotSearchInIngredients')
            }
          >
            <ActionIcon
              className="search-in-ingredients"
              variant={props.inIngredients ? 'light' : 'subtle'}
              color={props.inIngredients ? 'blue' : 'gray'}
              aria-label={t('tooltipSearchInIngredients')}
              aria-pressed={props.inIngredients}
              onClick={() => props.onInIngredientsChange(!props.inIngredients)}
            >
              <IconListDetails size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      }
    />
  );
}

/** Multi-select over users or categories, with the number of matching recipes per option. */
export function FilterSelect<T extends { id: number }>(props: {
  className: string;
  placeholder: string;
  nothingFound: string;
  items: T[];
  label: (item: T) => string;
  selected: T[];
  counts: Counts;
  onChange: (selected: T[]) => void;
}) {
  // typing on a phone opens the keyboard over the options
  const searchable = useMediaQuery('(min-width: 48em)', true);
  const selectedIds = props.selected.map((v) => String(v.id));
  return (
    <MultiSelect
      className={props.className}
      placeholder={props.selected.length ? undefined : props.placeholder}
      leftSection={<IconFilter size={16} />}
      data={props.items.map((item) => ({
        value: String(item.id),
        label: props.label(item),
        disabled: !props.counts[item.id] && !selectedIds.includes(String(item.id)),
      }))}
      value={selectedIds}
      onChange={(ids) => props.onChange(props.items.filter((v) => ids.includes(String(v.id))))}
      renderOption={({ option }) => {
        const id = Number(option.value);
        return (
          <Group justify="space-between" wrap="nowrap" flex={1}>
            <span>{option.label}</span>
            <Text size="xs" c="dimmed">
              {props.counts[id] ?? 0}
            </Text>
          </Group>
        );
      }}
      searchable={searchable}
      nothingFoundMessage={props.nothingFound}
      clearable
      hidePickedOptions={false}
      comboboxProps={{ shadow: 'md' }}
      // a visible scrollbar whenever the options overflow, also on touch
      scrollAreaProps={{ type: 'auto' }}
    />
  );
}

export function SortControl(props: {
  value: ISort;
  desc: boolean;
  onChange: (value: ISort, desc: boolean) => void;
}) {
  const [t] = useTranslation();
  const DirectionIcon = props.desc ? IconSortDescending : IconSortAscending;
  return (
    <Input.Wrapper className="sort-recipes" label={t('sort')}>
      <Group gap="xs" wrap="nowrap">
        {/* no select: on touch its read-only input still shows a text caret */}
        <SegmentedControl
          flex={1}
          aria-label={t('sort')}
          data={sortOptions.map((o) => ({ value: o.key, label: t(o.textKey) }))}
          value={props.value.key}
          onChange={(key) => {
            const option = sortOptions.find((o) => o.key === key);
            if (option) props.onChange(option, props.desc);
          }}
        />
        <ActionIcon
          variant="default"
          size="input-sm"
          aria-label={t('sortDirection')}
          onClick={() => props.onChange(props.value, !props.desc)}
        >
          <DirectionIcon size={18} />
        </ActionIcon>
      </Group>
    </Input.Wrapper>
  );
}
