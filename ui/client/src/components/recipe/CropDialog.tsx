import { useEffect, useRef, useState } from 'react';
import { Button, Dialog, DialogBody, DialogFooter, Spinner } from '@blueprintjs/core';
import ReactCrop, { PercentCrop } from 'react-image-crop';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { imageUrl } from '../helpers/Image';
import { useMobile } from '../helpers/CustomHooks';
import { AppToasterTop } from '../../util/toaster';
import recipesHandler, { ICropArea } from '../../util/Network';

import 'react-image-crop/dist/ReactCrop.css';
import './CropDialog.scss';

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
  const mobile = useMobile();
  const [preview, setPreview] = useState<HTMLImageElement>();
  const [quarterTurns, setQuarterTurns] = useState(0);
  // percent of the rotated image
  const [crop, setCrop] = useState<PercentCrop>(FULL);
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setPreview(img);
    img.onerror = () => AppToasterTop.show({ message: t('cropFailed'), intent: 'danger' });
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
    const name = await recipesHandler.cropImage(props.image, {
      x: crop.x / 100,
      y: crop.y / 100,
      width: Math.min(crop.width, 100 - crop.x) / 100,
      height: Math.min(crop.height, 100 - crop.y) / 100,
      rotation: (quarterTurns * 90) as ICropArea['rotation'],
    });
    setSaving(false);
    if (name) {
      props.onCropped(name);
    } else {
      AppToasterTop.show({ message: t('cropFailed'), intent: 'danger' });
    }
  };

  return (
    <Dialog
      isOpen={true}
      title={t('cropImage')}
      onClose={props.onClose}
      className={classNames('crop-dialog', { mobile })}
    >
      <DialogBody>
        <div className="crop-area">
          {!preview && <Spinner />}
          <ReactCrop
            className={classNames({ hidden: !preview })}
            crop={crop}
            onChange={(_, percent) => setCrop(percent)}
            keepSelection
            ruleOfThirds
          >
            <canvas ref={canvas} />
          </ReactCrop>
        </div>
        <div className="crop-controls">
          <Button
            variant="minimal"
            icon="image-rotate-left"
            title={t('rotateLeft')}
            aria-label={t('rotateLeft')}
            onClick={() => turn(3)}
          />
          <Button
            variant="minimal"
            icon="image-rotate-right"
            title={t('rotateRight')}
            aria-label={t('rotateRight')}
            onClick={() => turn(1)}
          />
        </div>
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button text={t('cancel')} onClick={props.onClose} />
            <Button
              intent="primary"
              text={t('apply')}
              loading={saving}
              disabled={!preview || !crop.width || !crop.height}
              onClick={() => void apply()}
            />
          </>
        }
      />
    </Dialog>
  );
}
