import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import recipesHandler, {
  IRecipe,
  ICategory,
  emptyRecipe,
  getUserInfo,
  IRecipeWithIngredientId,
} from '../../util/Network';
import {
  H1,
  EditableText,
  Classes,
  Button,
  H3,
  H5,
  H4,
  ButtonGroup,
  Icon,
  TextArea,
  H2,
  InputGroup,
  Dialog,
  AnchorButton,
  Alert,
  Tooltip,
  PopoverNext,
  DialogFooter,
  DialogBody,
} from '@blueprintjs/core';

import { AppToasterTop } from '../../util/toaster';
import { useTranslation } from 'react-i18next';
import { CategorySuggest } from '../helpers/CategorySuggest';
import MobileHeader from '../MobileHeader';
import ImagePart from './ImagePart';
import './Recipe.scss';
import classNames from 'classnames';
import { IDarkThemeProps } from '../../App';
import { useMobile, useOnline } from '../helpers/CustomHooks';
import { CategorySelect } from '../helpers/CategorySelect';
import ShareButton from './ShareButton';
import { DesktopIngredients, showDot } from './Ingredients';
import DescriptionTextArea from './DescriptionTextArea';
import CommentSection from './CommentSection';
import SideMenu, { INavigationLink } from '../SideMenu';
import { addShoppingItems } from '../ShoppingList';
import ReactRouterPrompt from 'react-router-prompt';
import { v4 } from 'uuid';

function verifyRecipe(recipe: IRecipe | IRecipeWithIngredientId): boolean {
  return recipe.title.trim() !== '' && recipe.category.id !== -1;
}

export default function Recipe(props: IDarkThemeProps) {
  let { id } = useParams();
  if (typeof id === 'undefined' || isNaN(parseInt(id))) {
    id = undefined;
  }
  const [t] = useTranslation();
  const navigate = useNavigate();

  const [state, setState] = useState({ editing: id === '-1', loaded: false, dirty: false });
  // Mirrors `state.editing` into a ref so the (stale-closure) SSE handler can read
  // the current value without re-subscribing on every edit toggle.
  const editingRef = useRef(state.editing);
  const originalImages = useRef<string[]>([]);
  const [recipe, setRecipe] = useState<IRecipeWithIngredientId>(emptyRecipe);
  // uploaded while editing but not saved yet; the api refuses to delete images still in use
  const unsavedUploads = useRef(new Set<string>());
  const [ingredientsText, setIngredientsText] = useState<string>(''); // for mobile
  const [mobileCancelIsOpen, setMobileCancelIsOpen] = useState(false);
  const [mobileDeleteIsOpen, setMobileDeleteIsOpen] = useState(false);
  const [error, setError] = useState(false);
  const mobile = useMobile();
  const online = useOnline();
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
    return () => {
      uploads.forEach((name) => void recipesHandler.deleteImage(name));
    };
  }, []);

  // unloading stuff
  useEffect(() => {
    if (state.dirty) {
      window.onbeforeunload = () => true;
    } else {
      window.onbeforeunload = null;
    }
  }, [state.dirty]);

  // load recipes
  useEffect(() => {
    window.scrollTo(0, 0);
    if (typeof id === 'undefined' || id === '-1') {
      setState({
        loaded: true,
        editing: true,
        dirty: false,
      });
      setRecipe(emptyRecipe);
      document.title = t('newRecipe');
    } else {
      const handleRecipesChange = (recipes: IRecipe[]) => {
        // A background SSE recipes update (e.g. another device changing any recipe)
        // must not interrupt an open edit session: clobbering `editing`/`dirty`/`recipe`
        // here would yank the user out of the editor and discard unsaved changes.
        // Save/discard/create all leave edit mode explicitly, so they still flow through.
        if (editingRef.current) {
          return;
        }
        if (typeof id === 'undefined') {
          console.error('hey, this should not happen');
          setError(true);
          return;
        }
        const idInt = parseInt(id);
        const r = recipes.find((r) => r.id === idInt);
        if (typeof r === 'undefined') {
          console.debug('recipe not found, deleted? Dunno what to do.');
          setError(true);
          return;
        }

        document.title = r.title;
        setState({
          editing: false,
          loaded: true,
          dirty: false,
        });
        const newRecipe: IRecipeWithIngredientId = {
          ...r,
          ingredients: r.ingredients.map((v) => ({ ingredient: v, id: v4() })),
        };
        setRecipe(newRecipe);
        setIngredientsText(
          r.ingredients.reduce((previous, current, index) => {
            return index === 0 ? current : `${previous}\n${current}`;
          }, ''),
        );
        setError(false);
      };
      recipesHandler.subscribe(handleRecipesChange);
      return () => {
        recipesHandler.unsubscribe(handleRecipesChange);
      };
    }
  }, [id, t]);

  const saveRecipe = async () => {
    if (!verifyRecipe(recipe)) {
      AppToasterTop.show({ message: t('minimalRecipe'), intent: 'danger' });
      return;
    }
    if (!state.dirty) {
      AppToasterTop.show({ message: t('recipeNotModified'), intent: 'primary' });
      setState((state) => ({ ...state, editing: false }));
      return;
    }
    setState((state) => ({ ...state, dirty: false }));
    const newRecipeWithIds = JSON.parse(JSON.stringify(recipe)) as IRecipeWithIngredientId;
    const newRecipe = {
      ...newRecipeWithIds,
      ingredients: recipe.ingredients.map((v) => v.ingredient),
    };

    if (mobile) {
      newRecipe.ingredients = ingredientsText.split('\n').filter((v) => v.trim().length > 0);
      newRecipeWithIds.ingredients = newRecipe.ingredients.map((v) => ({
        ingredient: v,
        id: v4(),
      }));
      setRecipe(newRecipeWithIds);
    } else {
      setIngredientsText(
        recipe.ingredients.reduce(
          (previous, current, index) =>
            index === 0 ? current.ingredient : `${previous}\n${current.ingredient}`,
          '',
        ),
      );
    }
    if (typeof id === 'undefined' || recipe.id === -1) {
      const newId = await recipesHandler.addRecipe(newRecipe);
      if (newId) {
        deleteUnsavedUploads(recipe.images);
        // Leave edit mode explicitly: the SSE handler (which used to do this on the
        // first recipes push) now skips while `editing` is true, so the freshly created
        // recipe would otherwise stay stuck in the editor after navigating to it.
        setState((state) => ({ ...state, editing: false, dirty: false }));
        void navigate(`/recipes/${newId}`);
        AppToasterTop.show({ message: t('recipeCreated'), intent: 'success' });
      } else {
        AppToasterTop.show({ message: t('recipeCreatedError'), intent: 'success' });
      }
      return;
    }

    const result = await recipesHandler
      .updateRecipe(newRecipe, originalImages.current)
      .catch(() => 0);
    if (result === 200) {
      const saved = recipesHandler.getRecipeOnce(recipe.id);
      if (saved) {
        setRecipe((draft) => ({ ...draft, images: saved.images }));
      }
      deleteUnsavedUploads(recipe.images);
      AppToasterTop.show({ message: t('recipeSaved'), intent: 'success' });
      setState((state) => ({ ...state, editing: false, dirty: false }));
    } else {
      setState((state) => ({ ...state, dirty: true }));
      AppToasterTop.show({
        message: t(result === 409 ? 'galleryConflict' : 'recipeSaveError'),
        intent: 'warning',
      });
    }
  };

  const handleCancelClick = () => {
    if (!state.dirty) {
      if (typeof id === 'undefined' || recipe.id === -1) {
        void navigate('/');
      } else {
        setState((state) => ({ ...state, editing: false }));
      }
    } else if (mobile) {
      setMobileCancelIsOpen(true);
    }
  };

  const handleDiscardClick = () => {
    if (mobile) {
      setMobileCancelIsOpen(false);
    }
    deleteUnsavedUploads([]);
    if (typeof id === 'undefined' || recipe.id === -1) {
      setState((state) => ({ ...state, dirty: false }));
      setTimeout(() => navigate('/'), 0);
    } else {
      setState((state) => ({ ...state, dirty: false }));
      const r = recipesHandler.getRecipeOnce(recipe.id);
      if (typeof r === 'undefined') {
        console.debug('recipe not found, deleted? Dunno what to do.');
        AppToasterTop.show({ message: 'Something unexpected happend.', intent: 'danger' });
        setTimeout(() => navigate('/'), 0);
        return;
      }
      document.title = r.title;
      setState({
        editing: false,
        loaded: true,
        dirty: false,
      });
      setRecipe({
        ...r,
        ingredients: r.ingredients.map((v) => ({ ingredient: v, id: v4() })),
      });
      setIngredientsText(
        r.ingredients.reduce((previous, current, index) => {
          return index === 0 ? current : `${previous}\n${current}`;
        }, ''),
      );
    }
  };

  const handleDeleteClick = async () => {
    if (await recipesHandler.deleteRecipe(recipe)) {
      if (mobile) {
        setMobileDeleteIsOpen(false);
      }
      AppToasterTop.show({ message: t('recipeDeleted'), intent: 'success' });
      void navigate('/');
    } else {
      AppToasterTop.show({ message: t('recipeNotDeleted'), intent: 'warning' });
    }
  };

  const handleSetEditable = () => {
    originalImages.current = recipe.images;
    setState((state) => ({ ...state, editing: true }));
  };
  const handleSetTitle = (v: string) => {
    setRecipe((recipe) => ({ ...recipe, title: v }));
    setState((state) => ({ ...state, dirty: true }));
  };
  const handleSetDescription = (v: string | undefined) => {
    setRecipe((recipe) => ({ ...recipe, description: v ?? '' }));
    setState((state) => ({ ...state, dirty: true }));
  };
  const handleSetCategory = (category: ICategory) => {
    setRecipe((recipe) => ({ ...recipe, category }));
    setState((state) => ({ ...state, dirty: true }));
  };
  const handleSetImages = (update: (images: string[]) => string[]) => {
    setRecipe((recipe) => ({ ...recipe, images: update(recipe.images) }));
    setState((state) => ({ ...state, dirty: true }));
  };
  const handleUploaded = (names: string[]) => {
    names.forEach((name) => unsavedUploads.current.add(name));
  };

  const navigationLinks: INavigationLink[] = [
    { to: '/', icon: 'git-repo', text: t('recipes'), active: true },
    { to: '/shoppingList', icon: 'shopping-cart', text: t('shoppingList') },
  ];

  const addIngredientsToShoppingList = () => {
    addShoppingItems(recipe.ingredients.filter(showDot).map((v) => v.ingredient));
    void navigate('/shoppingList');
  };

  const prompt = (
    <ReactRouterPrompt when={state.dirty}>
      {({ isActive, onConfirm, onCancel }) => (
        <Alert
          isOpen={isActive}
          cancelButtonText={t('cancel')}
          canEscapeKeyCancel={true}
          onCancel={onCancel}
          confirmButtonText={t('discardChanges')}
          intent="danger"
          onConfirm={onConfirm}
        >
          <p>{t('confirmCancel')}</p>
        </Alert>
      )}
    </ReactRouterPrompt>
  );

  if (mobile) {
    if (error) {
      return (
        <div className="body">
          <MobileHeader darkThemeProps={props} navigationLinks={navigationLinks} />
          <div className="recipe-container-mobile">
            <div className="text-wrapper">
              <H2 className="title">{t('notFound')}</H2>
            </div>
          </div>
        </div>
      );
    }
    return (
      <>
        {prompt}
        <MobileHeader darkThemeProps={props} navigationLinks={navigationLinks}>
          <Dialog
            className="mobile-cancel-dialog"
            isOpen={mobileCancelIsOpen}
            onClose={() => setMobileCancelIsOpen(false)}
            title={t('confirmCancelTitle')}
          >
            <DialogBody>
              <H5>{t('confirmCancelBody')}</H5>
            </DialogBody>
            <DialogFooter
              actions={
                <>
                  <Button
                    text={t('cancel')}
                    size="large"
                    className={'popover-left'}
                    onClick={() => setMobileCancelIsOpen(false)}
                  />
                  <Button
                    size="large"
                    text={t('discardChanges')}
                    intent="danger"
                    className={Classes.POPOVER_DISMISS}
                    onClick={handleDiscardClick}
                  />
                </>
              }
            />
          </Dialog>
          <Dialog
            className="mobile-delete-dialog"
            isOpen={mobileDeleteIsOpen}
            onClose={() => setMobileDeleteIsOpen(false)}
            title={t('confirmDeleteTitle')}
          >
            <DialogBody>
              <H5>{t('confirmDelete')}</H5>
            </DialogBody>
            <DialogFooter
              actions={
                <>
                  <Button
                    text={t('cancel')}
                    size="large"
                    className={'popover-left'}
                    onClick={() => setMobileDeleteIsOpen(false)}
                  />
                  <Button
                    size="large"
                    text={t('deleteRecipe')}
                    intent="danger"
                    className={Classes.POPOVER_DISMISS}
                    onClick={() => void handleDeleteClick()}
                  />
                </>
              }
            />
          </Dialog>
          {state.loaded && (
            <div className="edit-container">
              {state.editing ? (
                <>
                  <Button
                    text={t('cancel')}
                    intent="warning"
                    onClick={handleCancelClick}
                    variant="minimal"
                    size="large"
                  />
                  <Tooltip disabled={online} content={t('tooltipOffline')} position="bottom">
                    <Icon
                      className={classNames(
                        Classes.BUTTON,
                        Classes.MINIMAL,
                        online ? '' : Classes.DISABLED,
                      )}
                      icon="floppy-disk"
                      size={24}
                      intent="primary"
                      onClick={online ? () => void saveRecipe() : undefined}
                    />
                  </Tooltip>
                </>
              ) : (
                <>
                  <ShareButton recipe={recipe} />
                  <Tooltip
                    disabled={online && hasWriteAccess}
                    content={hasWriteAccess ? t('tooltipOffline') : t('tooltipNoWriteRecipe')}
                    position="bottom"
                  >
                    <>
                      <Icon
                        className={classNames(
                          Classes.BUTTON,
                          Classes.MINIMAL,
                          online && hasWriteAccess ? '' : Classes.DISABLED,
                        )}
                        icon="edit"
                        size={24}
                        intent="primary"
                        onClick={online && hasWriteAccess ? handleSetEditable : undefined}
                      />
                      <Icon
                        className={classNames(
                          Classes.BUTTON,
                          Classes.MINIMAL,
                          online && hasWriteAccess ? '' : Classes.DISABLED,
                        )}
                        icon="trash"
                        size={24}
                        onClick={
                          online && hasWriteAccess ? () => setMobileDeleteIsOpen(true) : undefined
                        }
                        intent="danger"
                      />
                    </>
                  </Tooltip>
                </>
              )}
            </div>
          )}
        </MobileHeader>
        <div className="recipe-container-mobile">
          <ImagePart
            images={recipe.images}
            setImages={handleSetImages}
            onUploaded={handleUploaded}
            editable={state.editing}
            className="image"
          />
          <div className="text-wrapper">
            <H2 className={classNames(state.loaded ? '' : Classes.SKELETON, 'title')}>
              {state.editing ? (
                <InputGroup
                  value={recipe.title}
                  size="large"
                  placeholder={t('phTitle')}
                  onChange={(event) => handleSetTitle(event.target.value)}
                />
              ) : (
                <span>{recipe.title}</span>
              )}
            </H2>
            <H3>
              <CategorySelect
                canAddCategory={true}
                noResultText={t('noCategoryFound')}
                className={classNames(
                  'category-select',
                  Classes.TEXT_MUTED,
                  state.loaded ? '' : Classes.SKELETON,
                )}
                disabled={!state.editing}
                placeholder={t('phCategoryMobile')}
                category={recipe.category}
                onCategorySelected={handleSetCategory}
              />
            </H3>

            <div className="ingredients-title-wrapper">
              <H4 className={classNames(Classes.INTENT_PRIMARY, Classes.ICON, 'ingredients-title')}>
                {t('ingredients')}:
              </H4>
              {recipe.ingredients.length > 0 && !state.editing && (
                <Button
                  text={t('addToShopping')}
                  variant="minimal"
                  intent="success"
                  icon="add"
                  onClick={addIngredientsToShoppingList}
                />
              )}
            </div>
            {state.editing ? (
              <TextArea
                className={classNames('ingredients-edit', Classes.EDITABLE_TEXT_INPUT)}
                autoResize={true}
                value={ingredientsText}
                placeholder={t('phIngredients')}
                onChange={(event) => {
                  setIngredientsText(event.target.value);
                  setState((state) => ({ ...state, dirty: true }));
                }}
              />
            ) : state.loaded ? (
              recipe.ingredients.length > 0 ? (
                recipe.ingredients.map((ingredient) => (
                  <div key={ingredient.id} className="ingredients-line">
                    {showDot(ingredient) && <Icon icon="dot" />}
                    <span className="ingredients-line-text">{ingredient.ingredient.trim()}</span>
                  </div>
                ))
              ) : (
                <div className={classNames(Classes.TEXT_MUTED, 'ingredients-line')}>
                  {t('noIngredients')}
                </div>
              )
            ) : (
              [1, 2, 3].map((_, index) => (
                <div key={-index} className="ingredients-line">
                  <Icon icon="dot" />
                  <span className={classNames('ingredients-line-text', Classes.SKELETON)} />
                </div>
              ))
            )}
            <H4 className={classNames(Classes.INTENT_PRIMARY, Classes.ICON, 'description-title')}>
              {t('description')}:
            </H4>

            <DescriptionTextArea
              value={recipe.description}
              changeValue={handleSetDescription}
              editable={state.editing}
              placeholder={state.editing ? t('phDescription') : t('noDescription')}
              className={classNames(state.loaded ? '' : Classes.SKELETON, 'description')}
            />
            <H5 className="user">{!state.editing && `${t('by')} ${recipe.user.user}.`}</H5>
          </div>
        </div>
        {recipe.id !== -1 && (
          <CommentSection
            comments={recipe.comments}
            username={status?.username ?? ''}
            recipeId={recipe.id}
            writeAccess={status?.write ?? false}
          />
        )}
        <div className="bottom-padding" />
      </>
    );
  } else {
    if (error) {
      return (
        <div className="body">
          <SideMenu darkModeProps={props} currentNavigation="recipes" />
          <div className="main-content">
            <div className="recipe-container">
              <div className="recipe">
                <H2>{t('notFound')}</H2>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return (
      <>
        {prompt}
        <div className="body">
          <SideMenu darkModeProps={props} currentNavigation="recipes" />
          <div className="main-content">
            <div className="recipe-container">
              <div className="recipe">
                <div className="title-wrapper">
                  <H1 className="title">
                    <EditableText
                      multiline={true}
                      className={classNames(state.loaded ? '' : Classes.SKELETON)}
                      placeholder={t('phTitle')}
                      disabled={!state.editing}
                      value={recipe.title}
                      onChange={handleSetTitle}
                    />
                  </H1>
                  {state.loaded && (
                    <div className="edit-container">
                      {state.editing ? (
                        <ButtonGroup>
                          <CancelButton
                            handleDiscardClick={handleDiscardClick}
                            popoverTarget={
                              <Button
                                text={t('cancelEdit')}
                                intent="warning"
                                onClick={handleCancelClick}
                              />
                            }
                          />
                          <Tooltip
                            disabled={online}
                            content={t('tooltipOffline')}
                            position="bottom"
                          >
                            <AnchorButton
                              disabled={!online}
                              icon="floppy-disk"
                              text={t('saveRecipe')}
                              intent="primary"
                              onClick={() => void saveRecipe()}
                            />
                          </Tooltip>
                        </ButtonGroup>
                      ) : (
                        <ButtonGroup>
                          <ShareButton recipe={recipe} />
                          <Tooltip
                            disabled={online && hasWriteAccess}
                            content={
                              hasWriteAccess ? t('tooltipOffline') : t('tooltipNoWriteRecipe')
                            }
                            position="bottom"
                          >
                            <AnchorButton
                              icon="edit"
                              disabled={!(online && hasWriteAccess)}
                              intent="primary"
                              text={t('editRecipe')}
                              onClick={handleSetEditable}
                            />
                          </Tooltip>
                          <DeleteButton
                            handleDeleteClick={handleDeleteClick}
                            disabled={!(online && hasWriteAccess)}
                            popoverTarget={
                              <Tooltip
                                disabled={online && hasWriteAccess}
                                content={
                                  hasWriteAccess ? t('tooltipOffline') : t('tooltipNoWriteRecipe')
                                }
                                position="bottom"
                              >
                                <AnchorButton
                                  text={t('deleteRecipe')}
                                  disabled={!(online && hasWriteAccess)}
                                  intent="warning"
                                  icon="trash"
                                />
                              </Tooltip>
                            }
                          />
                        </ButtonGroup>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-image-wrapper">
                  <div className="text-wrapper">
                    <H3>
                      <CategorySuggest
                        canAddCategory={true}
                        noResultText={t('noCategoryFound')}
                        className={classNames(
                          'category-select',
                          state.loaded ? '' : Classes.SKELETON,
                        )}
                        disabled={!state.editing}
                        placeholder={t('phCategory')}
                        initialCategory={recipe.category}
                        onCategorySelected={handleSetCategory}
                      />
                    </H3>
                    <div className="ingredients-title-wrapper">
                      <H4
                        className={classNames(
                          Classes.INTENT_PRIMARY,
                          Classes.ICON,
                          'ingredients-title',
                        )}
                      >
                        {t('ingredients')}:
                      </H4>
                      {recipe.ingredients.length > 0 && !state.editing && (
                        <Button
                          text={t('addToShopping')}
                          variant="minimal"
                          intent="success"
                          icon="add"
                          onClick={addIngredientsToShoppingList}
                        />
                      )}
                    </div>
                    <DesktopIngredients
                      ingredients={recipe.ingredients}
                      loaded={state.loaded}
                      editable={state.editing}
                      setIngredients={(ingredients) => {
                        setRecipe((recipe) => ({ ...recipe, ingredients }));
                        setState((state) => ({ ...state, dirty: true }));
                      }}
                    />
                  </div>
                  <ImagePart
                    images={recipe.images}
                    setImages={handleSetImages}
                    onUploaded={handleUploaded}
                    editable={state.editing}
                    className="image"
                  />
                </div>
                <H4
                  className={classNames(Classes.INTENT_PRIMARY, Classes.ICON, 'description-title')}
                >
                  {t('description')}:
                </H4>
                <DescriptionTextArea
                  value={recipe.description}
                  changeValue={handleSetDescription}
                  placeholder={state.editing ? t('phDescription') : t('noDescription')}
                  editable={state.editing}
                  className={classNames(state.loaded ? '' : Classes.SKELETON, 'description')}
                />
                <H5 className="user">{!state.editing && `${t('by')} ${recipe.user.user}.`}</H5>
              </div>
            </div>
            {recipe.id !== -1 && (
              <CommentSection
                comments={recipe.comments}
                username={status?.username ?? ''}
                recipeId={recipe.id}
                writeAccess={status?.write ?? false}
              />
            )}
          </div>
        </div>
        <div className="bottom-padding" />
      </>
    );
  }
}

function CancelButton(props: {
  handleDiscardClick?: (event: React.MouseEvent<HTMLElement, MouseEvent>) => void;
  popoverTarget: React.ReactNode;
}) {
  const [t] = useTranslation();
  return (
    <PopoverNext
      popoverClassName={Classes.POPOVER_CONTENT_SIZING}
      defaultIsOpen={false}
      placement="bottom"
      content={
        <div>
          <H5>{t('confirmCancelTitle')}</H5>
          <p>{t('confirmCancel')}</p>
          <div className="popover-button-container">
            <Button text={t('cancel')} className={'popover-left ' + Classes.POPOVER_DISMISS} />
            <Button
              text={t('discardChanges')}
              intent="danger"
              className={Classes.POPOVER_DISMISS}
              onClick={props.handleDiscardClick}
            />
          </div>
        </div>
      }
    >
      {props.popoverTarget}
    </PopoverNext>
  );
}

function DeleteButton(props: {
  handleDeleteClick: (event: React.MouseEvent<HTMLElement, MouseEvent>) => Promise<void>;
  popoverTarget: React.ReactNode;
  disabled?: boolean;
}) {
  const [t] = useTranslation();

  return (
    <PopoverNext
      popoverClassName={Classes.POPOVER_CONTENT_SIZING}
      defaultIsOpen={false}
      disabled={props.disabled}
      placement="bottom"
      content={
        <div>
          <H5>{t('confirmDeleteTitle')}</H5>
          <p>{t('confirmDelete')}</p>
          <div className="popover-button-container">
            <Button text={t('cancel')} className={'popover-left ' + Classes.POPOVER_DISMISS} />
            <Button
              text={t('deleteRecipe')}
              intent="danger"
              className={Classes.POPOVER_DISMISS}
              onClick={(e) => void props.handleDeleteClick(e)}
            />
          </div>
        </div>
      }
    >
      {props.popoverTarget}
    </PopoverNext>
  );
}
