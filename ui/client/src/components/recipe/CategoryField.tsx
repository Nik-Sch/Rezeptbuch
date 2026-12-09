import { useEffect, useState } from 'react';
import { Combobox, TextInput, useCombobox } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import recipesHandler, { ICategory, IRecipe } from '../../util/Network';
import { notify } from '../../util/notify';

interface IProps {
  value: ICategory;
  onChange: (category: ICategory) => void;
  className?: string;
}

/** Type to filter the categories; an unknown name can be created. */
export function CategoryField(props: IProps) {
  const [t] = useTranslation();
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const [categories, setCategories] = useState<ICategory[]>();
  const [search, setSearch] = useState(props.value.name);

  useEffect(() => {
    const handler = (_: IRecipe[], categories: ICategory[]) => setCategories(categories);
    recipesHandler.subscribe(handler);
    return () => recipesHandler.unsubscribe(handler);
  }, []);

  useEffect(() => setSearch(props.value.name), [props.value.name]);

  const query = search.trim();
  const filtered = (categories ?? []).filter((c) =>
    c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const exact = (categories ?? []).some((c) => c.name.toLowerCase() === query.toLowerCase());

  const select = async (value: string) => {
    combobox.closeDropdown();
    if (value === '$create') {
      const category = await recipesHandler.addCategory(query);
      if (category) {
        notify({ message: t('createdCategory'), intent: 'success' });
        setCategories((c) => [...(c ?? []), category]);
        props.onChange(category);
      } else {
        notify({ message: t('createdCategoryError'), intent: 'danger' });
        setSearch(props.value.name);
      }
      return;
    }
    const category = categories?.find((c) => String(c.id) === value);
    if (category) {
      props.onChange(category);
      setSearch(category.name);
    }
  };

  return (
    <Combobox store={combobox} onOptionSubmit={(value) => void select(value)}>
      <Combobox.Target>
        <TextInput
          className={props.className}
          classNames={{ input: 'display-font' }}
          label={t('category')}
          placeholder={t('phCategory')}
          value={search}
          disabled={typeof categories === 'undefined'}
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            combobox.openDropdown();
            combobox.updateSelectedOptionIndex();
          }}
          onClick={() => combobox.openDropdown()}
          onFocus={() => combobox.openDropdown()}
          onBlur={() => {
            combobox.closeDropdown();
            setSearch(props.value.name);
          }}
          rightSection={<Combobox.Chevron />}
          rightSectionPointerEvents="none"
        />
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Options mah={250} style={{ overflowY: 'auto' }}>
          {filtered.map((c) => (
            <Combobox.Option value={String(c.id)} key={c.id} active={c.id === props.value.id}>
              {c.name}
            </Combobox.Option>
          ))}
          {!exact && query.length > 0 && (
            <Combobox.Option value="$create">
              <IconPlus size={14} /> {t('create')} &quot;{query}&quot;
            </Combobox.Option>
          )}
          {filtered.length === 0 && query.length === 0 && (
            <Combobox.Empty>{t('noCategoryFound')}</Combobox.Empty>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
