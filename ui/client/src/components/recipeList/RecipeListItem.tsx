import { Text } from '@mantine/core';
import dayjs from 'dayjs';
import 'dayjs/locale/de';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IRecipe } from '../../util/Network';
import { MyImage } from '../helpers/Image';
import classes from './RecipeListItem.module.css';

dayjs.extend(localizedFormat);

export default function RecipeListItem({ recipe }: { recipe: IRecipe }) {
  const [, i18n] = useTranslation();
  return (
    <Link to={`/recipes/${recipe.id}`} className={`recipe-list-item ${classes.item}`}>
      <MyImage
        size={150}
        className={classes.thumb}
        fallback={true}
        image={recipe.images[0]}
        category={recipe.category}
      />
      <Text component="h3" fz="h3" fw={700} className={`display-font ${classes.title}`}>
        {recipe.title}
      </Text>
      <Text component="h5" fz="md" className={`display-font ${classes.category}`}>
        {recipe.category.name}
      </Text>
      <Text c="dimmed" size="sm" className={classes.description}>
        {recipe.description}
      </Text>
      <Text size="sm" className={`recipe-date ${classes.date}`}>
        {dayjs(recipe.date).locale(i18n.language).format('L')}
      </Text>
    </Link>
  );
}
