import { ReactNode } from 'react';
import { Button, Group, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconCirclePlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { v4 } from 'uuid';
import { ICategory, IRecipeWithIngredientId } from '../../util/Network';
import { isHeading, LineListEditor } from '../helpers/LineListEditor';
import { CategoryField } from './CategoryField';
import { DescriptionField, DescriptionText } from './Description';
import ImagePart from './ImagePart';
import classes from './Recipe.module.css';

interface IProps {
  recipe: IRecipeWithIngredientId;
  loaded: boolean;
  editing: boolean;
  /** the title row's buttons on wide screens */
  actions?: ReactNode;
  onChange?: (patch: Partial<IRecipeWithIngredientId>) => void;
  setImages?: (update: (images: string[]) => string[]) => void;
  onUploaded?: (names: string[]) => void;
  onAddToShopping?: () => void;
}

/** The recipe page's content in view or edit mode. */
export default function RecipeBody(props: IProps) {
  const [t] = useTranslation();
  const { recipe, loaded, editing } = props;
  const change = (patch: Partial<IRecipeWithIngredientId>) => props.onChange?.(patch);
  const hasImages = editing || recipe.images.length > 0;

  const ingredients = editing ? (
    <LineListEditor
      className="ingredients-edit"
      items={recipe.ingredients.map((v) => ({ id: v.id, text: v.ingredient }))}
      onChange={(lines) =>
        change({ ingredients: lines.map((l) => ({ id: l.id, ingredient: l.text })) })
      }
      create={(text) => ({ id: v4(), text })}
      addPlaceholder={t('phIngredients')}
    />
  ) : !loaded ? (
    <Stack gap="xs">
      {[80, 60, 70].map((w) => (
        <Skeleton key={w} height={16} width={`${w}%`} />
      ))}
    </Stack>
  ) : recipe.ingredients.length === 0 ? (
    <Text c="dimmed">{t('noIngredients')}</Text>
  ) : (
    <ul className={`ingredients ${classes.ingredients}`}>
      {recipe.ingredients.map((v) => (
        <li key={v.id} data-heading={isHeading(v.ingredient) || undefined}>
          {v.ingredient.trim()}
        </li>
      ))}
    </ul>
  );

  return (
    <div className={`recipe ${classes.layout}`} data-no-images={!hasImages || undefined}>
      {hasImages && (
        <ImagePart
          className={classes.images}
          images={recipe.images}
          editable={editing}
          setImages={props.setImages}
          onUploaded={props.onUploaded}
        />
      )}
      <Stack className={classes.head} gap="xs">
        <Group
          className="title-wrapper"
          align={editing ? 'flex-end' : 'flex-start'}
          wrap="nowrap"
          gap="md"
        >
          {editing ? (
            <TextInput
              className={classes.title}
              classNames={{ input: 'display-font' }}
              label={t('title')}
              placeholder={t('phTitle')}
              value={recipe.title}
              onChange={(event) => change({ title: event.currentTarget.value })}
            />
          ) : (
            <Skeleton visible={!loaded} className={classes.title}>
              <Title order={1} className={`title display-font ${classes.title}`}>
                {recipe.title || ' '}
              </Title>
            </Skeleton>
          )}
          {loaded && props.actions}
        </Group>
        {editing ? (
          <CategoryField
            value={recipe.category}
            onChange={(category: ICategory) => change({ category })}
          />
        ) : (
          <Skeleton visible={!loaded} width={loaded ? undefined : '40%'}>
            <Text size="lg" fs="italic" c="dimmed" className="category display-font">
              {recipe.category.name || ' '}
            </Text>
          </Skeleton>
        )}
      </Stack>
      <Stack className={classes.text} gap="xs">
        <Group justify="space-between" gap="xs">
          <Title order={4} c="blue">
            {t('ingredients')}:
          </Title>
          {!editing && recipe.ingredients.length > 0 && props.onAddToShopping && (
            <Button
              variant="subtle"
              color="green"
              size="compact-sm"
              leftSection={<IconCirclePlus size={16} />}
              onClick={props.onAddToShopping}
            >
              {t('addToShopping')}
            </Button>
          )}
        </Group>
        {ingredients}
      </Stack>
      <Stack className={classes.desc} gap="xs">
        <Title order={4} c="blue">
          {t('description')}:
        </Title>
        {editing ? (
          <DescriptionField
            value={recipe.description}
            onChange={(description) => change({ description })}
          />
        ) : (
          <Skeleton visible={!loaded}>
            <DescriptionText value={recipe.description} />
          </Skeleton>
        )}
        {!editing && loaded && (
          <Text fw={700} className="user">
            {t('by')} {recipe.user.user}.
          </Text>
        )}
      </Stack>
    </div>
  );
}
