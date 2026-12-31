import { useState } from 'react';
import { ActionIcon, Button, Center, Group, Loader, Modal } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconRotate2, IconRotateClockwise2 } from '@tabler/icons-react';
import ReactCrop, { PercentCrop } from 'react-image-crop';
import { useTranslation } from 'react-i18next';
import { imageUrl } from '../helpers/Image';
import { notify } from '../../util/notify';
import recipesHandler, { ICropArea } from '../../util/Network';

import 'react-image-crop/dist/ReactCrop.css';
import classes from './CropDialog.module.css';

const PREVIEW_SIZE = 2000;
const FULL: PercentCrop = { unit: '%', x: 0, y: 0, width: 100, height: 100 };

/** The same area on the image turned a quarter clockwise. */
function turnRight({ x, y, width, height }: PercentCrop): PercentCrop {
  return { unit: '%', x: 100 - y - height, y: x, width: height, height: width };
}

interface ICropDialogProps {
  image: string;
  onClose: () => void;
  onCropped: (name: string) => void;
}

/** Crops and rotates an image into a new one on the api; mount it per image (key). */
export function CropDialog(props: ICropDialogProps) {
  const [t] = useTranslation();
  const phone = useMediaQuery('(max-width: 47.99em)');
  const [preview, setPreview] = useState<{ width: number; height: number }>();
  const [quarterTurns, setQuarterTurns] = useState(0);
  // percent of the rotated image
  const [crop, setCrop] = useState<PercentCrop>(FULL);
  const [saving, setSaving] = useState(false);
  const sideways = quarterTurns % 2 === 1;
  const width = sideways ? preview?.height : preview?.width;
  const height = sideways ? preview?.width : preview?.height;
  const ratio = width && height ? width / height : 1;

  const turn = (turns: number) => {
    setQuarterTurns((q) => (q + turns) % 4);
    setCrop((c) => {
      for (let i = 0; i < turns; i++) {
        c = turnRight(c);
      }
      return c;
    });
  };

  const apply = async () => {
    setSaving(true);
    const name = await recipesHandler
      .cropImage(props.image, {
        x: crop.x / 100,
        y: crop.y / 100,
        width: Math.min(crop.width, 100 - crop.x) / 100,
        height: Math.min(crop.height, 100 - crop.y) / 100,
        rotation: (quarterTurns * 90) as ICropArea['rotation'],
      })
      .catch(() => undefined);
    setSaving(false);
    if (name) {
      props.onCropped(name);
    } else {
      notify({ message: t('cropFailed'), intent: 'danger' });
    }
  };

  return (
    <Modal
      opened
      onClose={() => !saving && props.onClose()}
      title={t('cropImage')}
      size="xl"
      fullScreen={phone}
      className="crop-dialog"
    >
      <div className={classes.area}>
        {!preview && (
          <Center>
            <Loader />
          </Center>
        )}
        <ReactCrop
          className={`${classes.crop} ${preview ? '' : classes.hidden}`}
          crop={crop}
          onChange={(_, percent) => setCrop(percent)}
          keepSelection
          ruleOfThirds
        >
          <div
            className={classes.frame}
            style={{
              width: `min(${width ?? 0}px, (var(--crop-height) - 24px) * ${ratio})`,
              aspectRatio: ratio,
            }}
          >
            <img
              src={imageUrl(props.image, PREVIEW_SIZE)}
              alt={t('altImage')}
              onLoad={({ currentTarget }) =>
                setPreview({
                  width: currentTarget.naturalWidth,
                  height: currentTarget.naturalHeight,
                })
              }
              onError={() => notify({ message: t('cropFailed'), intent: 'danger' })}
              style={{
                width: sideways ? `${100 / ratio}%` : '100%',
                transform: `translate(-50%, -50%) rotate(${quarterTurns * 90}deg)`,
              }}
            />
          </div>
        </ReactCrop>
      </div>
      <Group justify="center" gap="xs" mt="sm">
        <ActionIcon
          variant="default"
          size="lg"
          title={t('rotateLeft')}
          aria-label={t('rotateLeft')}
          onClick={() => turn(3)}
        >
          <IconRotate2 size={20} />
        </ActionIcon>
        <ActionIcon
          variant="default"
          size="lg"
          title={t('rotateRight')}
          aria-label={t('rotateRight')}
          onClick={() => turn(1)}
        >
          <IconRotateClockwise2 size={20} />
        </ActionIcon>
      </Group>
      <Group justify="flex-end" gap="xs" mt="md">
        <Button variant="default" disabled={saving} onClick={props.onClose}>
          {t('cancel')}
        </Button>
        <Button
          loading={saving}
          disabled={!preview || !crop.width || !crop.height}
          onClick={() => void apply()}
        >
          {t('apply')}
        </Button>
      </Group>
    </Modal>
  );
}
