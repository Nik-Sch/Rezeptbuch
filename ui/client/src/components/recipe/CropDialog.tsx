import { useEffect, useRef, useState } from 'react';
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
  const [preview, setPreview] = useState<HTMLImageElement>();
  const [quarterTurns, setQuarterTurns] = useState(0);
  // percent of the rotated image
  const [crop, setCrop] = useState<PercentCrop>(FULL);
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setPreview(img);
    img.onerror = () => notify({ message: t('cropFailed'), intent: 'danger' });
    img.src = imageUrl(props.image, PREVIEW_SIZE);
  }, [props.image, t]);

  // the rotated preview, which the crop percentages refer to
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!preview || !ctx) {
      return;
    }
    const { naturalWidth: w, naturalHeight: h } = preview;
    const sideways = quarterTurns % 2 === 1;
    ctx.canvas.width = sideways ? h : w;
    ctx.canvas.height = sideways ? w : h;
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.rotate((quarterTurns * Math.PI) / 2);
    ctx.drawImage(preview, -w / 2, -h / 2);
  }, [preview, quarterTurns]);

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
          <canvas ref={canvas} />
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
