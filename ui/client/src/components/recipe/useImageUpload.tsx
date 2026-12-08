import { Progress } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useTranslation } from 'react-i18next';
import { notify } from '../../util/notify';
import recipesHandler from '../../util/Network';

export const MAX_RECIPE_IMAGES = 10; // keep in sync with api/app.py

function renderProgress(progress: number, failure?: boolean) {
  const done = progress >= 1 && typeof failure !== 'undefined';
  const color = !done ? 'blue' : failure ? 'red' : 'green';
  return {
    message: <Progress color={color} value={progress * 100} striped={!done} animated={!done} />,
    color,
    autoClose: done ? 2000 : false,
    withCloseButton: done,
  } as const;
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
      notify({ message: t('onlyImages'), intent: 'warning' });
    }
    files = images;
    if (files.length > freeSlots) {
      notify({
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
    const id = notifications.show(renderProgress(0));
    const names = await Promise.all(
      files.map((file, i) =>
        uploadOne(file, (bytes) => {
          loaded[i] = bytes;
          const progress = loaded.reduce((a, b) => a + b, 0) / total;
          notifications.update({ id, ...renderProgress(Math.min(progress, 0.99)) });
        }),
      ),
    );
    const uploaded = names.filter((n): n is string => typeof n === 'string');
    notifications.update({ id, ...renderProgress(1, uploaded.length < files.length) });
    return uploaded;
  };
}
