import { ReactNode, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Button, Group, Modal, Text, Title, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconDeviceFloppy, IconPencil, IconPhotoPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import ReactRouterPrompt from 'react-router-prompt';
import { v4 } from 'uuid';
import recipesHandler, {
  emptyRecipe,
  getUserInfo,
  IRecipe,
  IRecipeWithIngredientId,
} from '../../util/Network';
import { notify } from '../../util/notify';
import { useMobile, useOnline } from '../helpers/CustomHooks';
import { isHeading } from '../helpers/LineListEditor';
import { ShellHeader } from '../layout/ShellSlots';
import { addShoppingItems } from '../ShoppingList';
import CommentSection from './CommentSection';
import { ContributionDialog } from './ContributionDialog';
import { MAX_RECIPE_IMAGES } from './useImageUpload';
import RecipeBody from './RecipeBody';
import ShareButton from './ShareButton';

const withIds = (r: IRecipe): IRecipeWithIngredientId => ({
  ...r,
  ingredients: r.ingredients.map((ingredient) => ({ ingredient, id: v4() })),
});

/** A button with a label on wide screens, an icon in the phone header. */
function Action(props: {
  compact: boolean;
  label: string;
  icon: ReactNode;
  color?: string;
  /** the header icon's colour, if not `color` */
  compactColor?: string;
  variant?: string;
  /** shown as tooltip; the action does nothing then */
  disabledReason?: string;
  onClick: () => void;
}) {
  const disabled = typeof props.disabledReason !== 'undefined';
  const common = {
    'aria-label': props.label,
    'aria-disabled': disabled || undefined,
    'data-disabled': disabled || undefined,
    onClick: disabled ? undefined : props.onClick,
  };
  return (
    <Tooltip label={props.disabledReason} disabled={!disabled}>
      {props.compact ? (
        <ActionIcon
          {...common}
          color={props.compactColor ?? props.color}
          variant="subtle"
          size="lg"
        >
          {props.icon}
        </ActionIcon>
      ) : (
        <Button
          {...common}
          color={props.color}
          variant={props.variant ?? 'filled'}
          leftSection={props.icon}
        >
          {props.label}
        </Button>
      )}
    </Tooltip>
  );
}

/** Joined buttons on wide screens, separate icons in the phone header. */
function ActionGroup(props: { compact: boolean; children: ReactNode }) {
  return props.compact ? (
    <Group gap="xs" wrap="nowrap" className="edit-container">
      {props.children}
    </Group>
  ) : (
    <Button.Group className="edit-container">{props.children}</Button.Group>
  );
}

export default function Recipe() {
  let { id } = useParams();
  if (typeof id === 'undefined' || isNaN(parseInt(id))) {
    id = undefined;
  }
  const isNew = typeof id === 'undefined' || id === '-1';
  const [t] = useTranslation();
  const navigate = useNavigate();
  const mobile = useMobile();
  const online = useOnline();

  const [state, setState] = useState({ editing: isNew, loaded: false, dirty: false });
  // read by the SSE handler without resubscribing on every edit toggle
  const editingRef = useRef(state.editing);
  const [recipe, setRecipe] = useState<IRecipeWithIngredientId>(emptyRecipe);
  // uploaded while editing but not saved yet; the api refuses to delete images still in use
  const unsavedUploads = useRef(new Set<string>());
  const [contributingTo, setContributingTo] = useState<number>();
  const [error, setError] = useState(false);
  const status = getUserInfo();
  const hasWriteAccess =
    typeof status !== 'undefined' && status.write && status.username === recipe.user.user;

  useEffect(() => {
    editingRef.current = state.editing;
  }, [state.editing]);

  const deleteUnsavedUploads = (keep: string[]) => {
    for (const name of unsavedUploads.current) {
      if (!keep.includes(name)) {
        void recipesHandler.deleteImage(name);
      }
    }
    unsavedUploads.current.clear();
  };

  // leaving the page without saving
  useEffect(() => {
    const uploads = unsavedUploads.current;
    return () => uploads.forEach((name) => void recipesHandler.deleteImage(name));
  }, []);

  useEffect(() => {
    window.onbeforeunload = state.dirty ? () => true : null;
  }, [state.dirty]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (isNew || typeof id === 'undefined') {
      setState({ loaded: true, editing: true, dirty: false });
      setRecipe(emptyRecipe);
      document.title = t('newRecipe');
      return;
    }
    const recipeId = parseInt(id);
    const handleRecipesChange = (recipes: IRecipe[]) => {
      // a background update must not interrupt an open edit session
      if (editingRef.current) {
        return;
      }
      const r = recipes.find((r) => r.id === recipeId);
      if (typeof r === 'undefined') {
        setError(true);
        return;
      }
      document.title = r.title;
      setState({ editing: false, loaded: true, dirty: false });
      setRecipe(withIds(r));
      setError(false);
    };
    recipesHandler.subscribe(handleRecipesChange);
    return () => recipesHandler.unsubscribe(handleRecipesChange);
  }, [id, isNew, t]);

  const change = (patch: Partial<IRecipeWithIngredientId>) => {
    setRecipe((recipe) => ({ ...recipe, ...patch }));
    setState((state) => ({ ...state, dirty: true }));
  };

  const saveRecipe = async () => {
    const ingredients = recipe.ingredients.filter((v) => v.ingredient.trim() !== '');
    if (recipe.title.trim() === '' || recipe.category.id === -1) {
      notify({ message: t('minimalRecipe'), intent: 'danger' });
      return;
    }
    if (!state.dirty) {
      notify({ message: t('recipeNotModified'), intent: 'primary' });
      setState((state) => ({ ...state, editing: false }));
      return;
    }
    setState((state) => ({ ...state, dirty: false }));
    setRecipe((recipe) => ({ ...recipe, ingredients }));
    const newRecipe: IRecipe = { ...recipe, ingredients: ingredients.map((v) => v.ingredient) };

    if (isNew || recipe.id === -1) {
      const newId = await recipesHandler.addRecipe(newRecipe);
      if (newId) {
        deleteUnsavedUploads(recipe.images);
        // the SSE handler skips while editing, so leave edit mode explicitly
        setState((state) => ({ ...state, editing: false, dirty: false }));
        void navigate(`/recipes/${newId}`);
        notify({ message: t('recipeCreated'), intent: 'success' });
      } else {
        notify({ message: t('recipeCreatedError'), intent: 'danger' });
      }
      return;
    }
    if ((await recipesHandler.updateRecipe(newRecipe)) === true) {
      deleteUnsavedUploads(recipe.images);
      notify({ message: t('recipeSaved'), intent: 'success' });
      setState((state) => ({ ...state, editing: false, dirty: false }));
    } else {
      notify({ message: t('recipeSaveError'), intent: 'warning' });
    }
  };

  const discard = () => {
    deleteUnsavedUploads([]);
    if (isNew || recipe.id === -1) {
      setState((state) => ({ ...state, dirty: false }));
      setTimeout(() => void navigate('/'), 0);
      return;
    }
    const r = recipesHandler.getRecipeOnce(recipe.id);
    if (typeof r === 'undefined') {
      notify({ message: 'Something unexpected happend.', intent: 'danger' });
      setTimeout(() => void navigate('/'), 0);
      return;
    }
    document.title = r.title;
    setState({ editing: false, loaded: true, dirty: false });
    setRecipe(withIds(r));
  };

  const cancel = () => {
    if (state.dirty) {
      modals.openConfirmModal({
        title: t('confirmCancelTitle'),
        children: <Text size="sm">{t('confirmCancel')}</Text>,
        labels: { confirm: t('discardChanges'), cancel: t('cancel') },
        confirmProps: { color: 'red' },
        onConfirm: discard,
      });
    } else if (isNew || recipe.id === -1) {
      void navigate('/');
    } else {
      setState((state) => ({ ...state, editing: false }));
    }
  };

  const confirmDelete = () =>
    modals.openConfirmModal({
      title: t('confirmDeleteTitle'),
      children: <Text size="sm">{t('confirmDelete')}</Text>,
      labels: { confirm: t('deleteRecipe'), cancel: t('cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        void recipesHandler.deleteRecipe(recipe).then((ok) => {
          if (ok) {
            notify({ message: t('recipeDeleted'), intent: 'success' });
            void navigate('/');
          } else {
            notify({ message: t('recipeNotDeleted'), intent: 'warning' });
          }
        }),
    });

  if (error) {
    return (
      <div className="main-content">
        <Title order={2}>{t('notFound')}</Title>
      </div>
    );
  }

  const canContribute = state.loaded && !isNew && status?.write && !hasWriteAccess;
  const writeReason = !online
    ? t('tooltipOffline')
    : hasWriteAccess
      ? undefined
      : t('tooltipNoWriteRecipe');
  const actions = (compact: boolean) =>
    state.editing ? (
      <ActionGroup compact={compact}>
        <Action
          compact={compact}
          label={t('cancelEdit')}
          icon={<IconX size={compact ? 22 : 16} />}
          color="orange"
          onClick={cancel}
        />
        <Action
          compact={compact}
          label={t('saveRecipe')}
          icon={<IconDeviceFloppy size={compact ? 22 : 16} />}
          variant="filled"
          disabledReason={online ? undefined : t('tooltipOffline')}
          onClick={() => void saveRecipe()}
        />
      </ActionGroup>
    ) : (
      <ActionGroup compact={compact}>
        <ShareButton recipe={recipe} compact={compact} />
        {canContribute && (
          <Action
            compact={compact}
            label={t('contributeImages')}
            icon={<IconPhotoPlus size={compact ? 22 : 16} />}
            disabledReason={
              !online
                ? t('tooltipOffline')
                : recipe.images.length >= MAX_RECIPE_IMAGES
                  ? t('tooManyImages', { max: MAX_RECIPE_IMAGES })
                  : undefined
            }
            onClick={() => setContributingTo(recipe.id)}
          />
        )}
        <Action
          compact={compact}
          label={t('editRecipe')}
          icon={<IconPencil size={compact ? 22 : 16} />}
          disabledReason={writeReason}
          onClick={() => setState((state) => ({ ...state, editing: true }))}
        />
        <Action
          compact={compact}
          label={t('deleteRecipe')}
          icon={<IconTrash size={compact ? 22 : 16} />}
          color="orange"
          compactColor="red"
          disabledReason={writeReason}
          onClick={confirmDelete}
        />
      </ActionGroup>
    );

  return (
    <>
      {canContribute && contributingTo === recipe.id && (
        <ContributionDialog
          recipeId={recipe.id}
          saved={recipe.images}
          online={online}
          onClose={() => setContributingTo(undefined)}
        />
      )}
      <ReactRouterPrompt when={state.dirty}>
        {({ isActive, onConfirm, onCancel }) => (
          <Modal opened={isActive} onClose={onCancel} title={t('confirmCancelTitle')}>
            <Text size="sm">{t('confirmCancel')}</Text>
            <Group justify="flex-end" gap="xs" mt="md">
              <Button variant="default" onClick={onCancel}>
                {t('cancel')}
              </Button>
              <Button color="red" onClick={onConfirm}>
                {t('discardChanges')}
              </Button>
            </Group>
          </Modal>
        )}
      </ReactRouterPrompt>
      {mobile && state.loaded && <ShellHeader>{actions(true)}</ShellHeader>}
      <div className="main-content">
        <RecipeBody
          recipe={recipe}
          loaded={state.loaded}
          editing={state.editing}
          actions={mobile ? undefined : actions(false)}
          onChange={change}
          setImages={(update) => {
            setRecipe((recipe) => ({ ...recipe, images: update(recipe.images) }));
            setState((state) => ({ ...state, dirty: true }));
          }}
          onUploaded={(names) => names.forEach((name) => unsavedUploads.current.add(name))}
          onAddToShopping={() => {
            addShoppingItems(
              recipe.ingredients.filter((v) => !isHeading(v.ingredient)).map((v) => v.ingredient),
            );
            void navigate('/shoppingList');
          }}
        />
        {recipe.id !== -1 && (
          <CommentSection
            comments={recipe.comments}
            username={status?.username ?? ''}
            recipeId={recipe.id}
            writeAccess={status?.write ?? false}
          />
        )}
      </div>
    </>
  );
}
