import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { v4 } from 'uuid';
import { emptyRecipe, fetchUniqueRecipe, IRecipeWithIngredientId } from '../../util/Network';
import { useMobile } from '../helpers/CustomHooks';
import { ShellHeader } from '../layout/ShellSlots';
import CommentSection from './CommentSection';
import RecipeBody from './RecipeBody';
import ShareButton from './ShareButton';

/** A recipe shared without an account: read-only. */
export default function UniqueRecipe() {
  const { id } = useParams();
  const [t] = useTranslation();
  const mobile = useMobile();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [recipe, setRecipe] = useState<IRecipeWithIngredientId>(emptyRecipe);

  useEffect(() => {
    if (typeof id === 'undefined') {
      setError(true);
      return;
    }
    void fetchUniqueRecipe(id).then((fetched) => {
      if (typeof fetched === 'undefined') {
        setError(true);
        return;
      }
      document.title = fetched.title;
      setRecipe({
        ...fetched,
        ingredients: fetched.ingredients.map((v) =>
          typeof v === 'string' ? { ingredient: v, id: v4() } : v,
        ),
      });
      setLoaded(true);
    });
  }, [id]);

  if (error) {
    return (
      <div className="main-content">
        <Title order={2}>{t('notFound')}</Title>
      </div>
    );
  }
  return (
    <>
      {mobile && loaded && (
        <ShellHeader>
          <ShareButton recipe={recipe} compact />
        </ShellHeader>
      )}
      <div className="main-content">
        <RecipeBody
          recipe={recipe}
          loaded={loaded}
          editing={false}
          actions={mobile ? undefined : <ShareButton recipe={recipe} />}
        />
        {recipe.id !== -1 && (
          <CommentSection
            comments={recipe.comments}
            username=""
            recipeId={recipe.id}
            writeAccess={false}
          />
        )}
      </div>
    </>
  );
}
