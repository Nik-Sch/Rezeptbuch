import { useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  SegmentedControl,
  Slider,
} from '@blueprintjs/core';
import Cropper, { Area, Point } from 'react-easy-crop';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { imageUrl } from '../helpers/Image';
import { useMobile } from '../helpers/CustomHooks';
import { AppToasterTop } from '../../util/toaster';
import recipesHandler from '../../util/Network';

import './CropDialog.scss';

const PREVIEW_SIZE = 2000;
const ASPECTS: Record<string, number> = { '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4 };

interface ICropDialogProps {
  image: string;
  onClose: () => void;
  onCropped: (name: string) => void;
}

/** Crops and rotates an image into a new one on the api; mount it per image (key). */
export function CropDialog(props: ICropDialogProps) {
  const [t] = useTranslation();
  const mobile = useMobile();
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [straighten, setStraighten] = useState(0);
  const [aspectKey, setAspectKey] = useState('original');
  const [mediaAspect, setMediaAspect] = useState<number>();
  const [saving, setSaving] = useState(false);
  // the cropper measures its container, which is scaled while the dialog opens
  const [opened, setOpened] = useState(false);
  // percent of the rotated image's bounding box
  const area = useRef<Area>(undefined);

  const rotation = quarterTurns * 90 + straighten;
  const original = mediaAspect ?? 1;
  const aspect = ASPECTS[aspectKey] ?? (quarterTurns % 2 ? 1 / original : original);

  const apply = async () => {
    if (!area.current) {
      return;
    }
    const { x, y, width, height } = area.current;
    setSaving(true);
    const name = await recipesHandler.cropImage(props.image, {
      x: x / 100,
      y: y / 100,
      width: Math.min(width, 100 - x) / 100,
      height: Math.min(height, 100 - y) / 100,
      rotation,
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
      onOpened={() => setOpened(true)}
      className={classNames('crop-dialog', { mobile })}
    >
      <DialogBody>
        <div className="crop-area">
          {opened && (
            <Cropper
              image={imageUrl(props.image, PREVIEW_SIZE)}
              crop={crop}
              zoom={zoom}
              rotation={rotation}
              aspect={aspect}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(percent) => (area.current = percent)}
              onMediaLoaded={(media) => setMediaAspect(media.naturalWidth / media.naturalHeight)}
            />
          )}
        </div>
        <div className="crop-controls">
          <SegmentedControl
            size="small"
            value={aspectKey}
            onValueChange={setAspectKey}
            options={[
              { label: t('aspectOriginal'), value: 'original' },
              ...Object.keys(ASPECTS).map((key) => ({ label: key, value: key })),
            ]}
          />
          <div>
            <Button
              variant="minimal"
              icon="image-rotate-left"
              title={t('rotateLeft')}
              aria-label={t('rotateLeft')}
              onClick={() => setQuarterTurns((q) => (q + 3) % 4)}
            />
            <Button
              variant="minimal"
              icon="image-rotate-right"
              title={t('rotateRight')}
              aria-label={t('rotateRight')}
              onClick={() => setQuarterTurns((q) => (q + 1) % 4)}
            />
          </div>
        </div>
        <FormGroup label={t('zoom')} inline>
          <Slider
            min={1}
            max={3}
            stepSize={0.01}
            labelRenderer={false}
            value={zoom}
            onChange={setZoom}
          />
        </FormGroup>
        <FormGroup label={t('straighten')} inline>
          <Slider
            min={-45}
            max={45}
            stepSize={1}
            labelStepSize={45}
            labelRenderer={(value) => `${value}°`}
            value={straighten}
            onChange={setStraighten}
          />
        </FormGroup>
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button text={t('cancel')} onClick={props.onClose} />
            <Button
              intent="primary"
              text={t('apply')}
              loading={saving}
              onClick={() => void apply()}
            />
          </>
        }
      />
    </Dialog>
  );
}
