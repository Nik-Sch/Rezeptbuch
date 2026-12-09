import { ReactNode, useEffect, useRef, useState } from 'react';
import { Combobox, Group, Text, Textarea, Tooltip, useCombobox } from '@mantine/core';
import { IconExternalLink } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import recipesHandler, { IRecipe } from '../../util/Network';
import classes from './Recipe.module.css';

function useRecipes() {
  const [recipes, setRecipes] = useState<IRecipe[]>([]);
  useEffect(() => recipesHandler.subscribe(setRecipes), []);
  return recipes;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function highlight(text: string, query: string) {
  if (query.length === 0) {
    return text;
  }
  return text
    .split(new RegExp(`(${escapeRegExp(query)})`, 'gi'))
    .map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

/** The `#query` around the caret, if any. */
function hashAt(text: string, caret: number) {
  const regex = /#([\da-zA-Z]*)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    if (caret >= start && caret <= regex.lastIndex) {
      return { start, length: match[0].length, query: match[1] };
    }
  }
}

interface IFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/** Typing `#` suggests recipes and inserts `#<id>`. */
export function DescriptionField(props: IFieldProps) {
  const [t] = useTranslation();
  const recipes = useRecipes();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [hash, setHash] = useState<ReturnType<typeof hashAt>>();
  const combobox = useCombobox({ onDropdownClose: () => setHash(undefined) });

  const matches = hash
    ? recipes
        .filter(
          (r) =>
            String(r.id).includes(hash.query) ||
            r.title.toLowerCase().includes(hash.query.toLowerCase()),
        )
        .slice(0, 50)
    : [];
  const opened = matches.length > 0;

  useEffect(() => {
    if (opened) {
      combobox.openDropdown();
      combobox.selectFirstOption();
    } else {
      combobox.closeDropdown();
    }
  }, [opened, hash?.query]);

  const update = (value: string, caret: number) => {
    props.onChange(value);
    setHash(hashAt(value, caret));
  };

  const insert = (id: string) => {
    if (!hash) {
      return;
    }
    const text = `#${id}`;
    const value =
      props.value.slice(0, hash.start) + text + props.value.slice(hash.start + hash.length);
    props.onChange(value);
    combobox.closeDropdown();
    const caret = hash.start + text.length;
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(caret, caret);
    });
  };

  return (
    <Combobox store={combobox} onOptionSubmit={insert} position="bottom-start">
      <Combobox.Target withKeyboardNavigation={opened}>
        <Textarea
          ref={textarea}
          className="description"
          autosize
          minRows={3}
          placeholder={t('phDescription')}
          value={props.value}
          onChange={(event) =>
            update(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)
          }
          onKeyDown={(event) => {
            if (event.key === 'Escape' && opened) {
              event.preventDefault();
              combobox.closeDropdown();
            }
          }}
          onBlur={() => combobox.closeDropdown()}
        />
      </Combobox.Target>
      <Combobox.Dropdown className="description-select-popover">
        <Combobox.Options mah={300} style={{ overflowY: 'auto' }}>
          {matches.map((r) => (
            <Combobox.Option value={String(r.id)} key={r.id}>
              <Group justify="space-between" wrap="nowrap" gap="md">
                <span>
                  {highlight(r.title, hash?.query ?? '')} (<em>{r.category.name}</em>)
                </span>
                <Text size="xs" c="dimmed" className="description-recipe-id">
                  #{r.id}
                </Text>
              </Group>
            </Combobox.Option>
          ))}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

/** `#<id>` becomes a recipe link, http(s)/www URLs external links. */
export function DescriptionText(props: { value: string }) {
  const [t] = useTranslation();
  const recipes = useRecipes();
  if (props.value.trim() === '') {
    return (
      <Text c="dimmed" className="description">
        {t('noDescription')}
      </Text>
    );
  }
  const tokens: ReactNode[] = [];
  // URLs first so a fragment like `page#12` isn't taken as a recipe ref
  const regexp = /(\b(?:https?:\/\/|www\.)[^\s<>"]+)|#(\d+)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regexp.exec(props.value)) !== null) {
    tokens.push(props.value.slice(lastIndex, match.index));
    if (match[1]) {
      // sentence punctuation after a URL stays outside the link
      const url = match[1].replace(/[.,;:!?)\]'"]+$/, '');
      lastIndex = match.index + url.length;
      regexp.lastIndex = lastIndex;
      tokens.push(
        <a
          key={lastIndex}
          href={/^https?:\/\//i.test(url) ? url : `https://${url}`}
          target="_blank"
          rel="noopener noreferrer"
          className={classes.url}
        >
          {url}
          <IconExternalLink size={14} className={classes.urlIcon} />
        </a>,
      );
      continue;
    }
    lastIndex = regexp.lastIndex;
    const recipe = recipes.find((r) => r.id === parseInt(match![2]));
    tokens.push(
      recipe ? (
        <Tooltip
          key={lastIndex}
          label={
            <>
              {recipe.title}
              <br />
              <em>{recipe.category.name}</em>
            </>
          }
        >
          <Link to={`/recipes/${recipe.id}`}>{match[0]}</Link>
        </Tooltip>
      ) : (
        match[0]
      ),
    );
  }
  tokens.push(props.value.slice(lastIndex));
  return <Text className={`description ${classes.description}`}>{tokens}</Text>;
}
