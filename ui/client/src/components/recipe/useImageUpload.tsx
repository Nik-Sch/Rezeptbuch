import { Classes, Intent, ProgressBar } from '@blueprintjs/core';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { AppToasterTop } from '../../util/toaster';
import recipesHandler from '../../util/Network';

export const MAX_RECIPE_IMAGES = 10; // keep in sync with api/app.py

function renderProgress(progress: number, failure?: boolean) {
  const done = progress >= 1 && typeof failure !== 'undefined';
  return {
    message: (
      <ProgressBar
        className={classNames('docs-toast-progress', { [Classes.PROGRESS_NO_STRIPES]: done })}
        intent={!done ? Intent.PRIMARY : failure ? Intent.DANGER : Intent.SUCCESS}
        value={progress}
      />
    ),
    timeout: done ? 2000 : 0,
  };
}

function uploadOne(file: File, onProgress: (loaded: number) => void): Promise<string | undefined> {
  return new Promise((resolve) => {
    recipesHandler.uploadImage(file, {
      onUploadProgress: (event) => onProgress(event.loaded),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      onSuccess: (response) => resolve(response.data.name as string),
      onFailure: () => resolve(undefined),
    });
  });
}

/** Uploads the image files in parallel behind one progress toast; resolves with their names. */
export function useImageUpload() {
  const [t] = useTranslation();

  return async (files: File[], freeSlots: number): Promise<string[]> => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length < files.length) {
      AppToasterTop.show({ message: t('onlyImages'), intent: 'warning' });
    }
    files = images;
    if (files.length > freeSlots) {
      AppToasterTop.show({
        message: t('tooManyImages', { max: MAX_RECIPE_IMAGES }),
        intent: 'warning',
      });
      files = files.slice(0, Math.max(freeSlots, 0));
    }
    if (files.length === 0) {
      return [];
    }
    const total = files.reduce((sum, f) => sum + f.size, 0) || 1;
    const loaded = files.map(() => 0);
    const toastKey = AppToasterTop.show(renderProgress(0));
    const names = await Promise.all(
      files.map((file, i) =>
        uploadOne(file, (bytes) => {
          loaded[i] = bytes;
          const progress = loaded.reduce((a, b) => a + b, 0) / total;
          AppToasterTop.show(renderProgress(Math.min(progress, 0.99)), toastKey);
        }),
      ),
    );
    const uploaded = names.filter((n): n is string => typeof n === 'string');
    AppToasterTop.show(renderProgress(1, uploaded.length < files.length), toastKey);
    return uploaded;
  };
}
