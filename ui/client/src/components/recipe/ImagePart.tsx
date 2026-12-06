import React, { useState } from 'react';
import { Button, Classes, Dialog } from '@blueprintjs/core';
import { MyImage } from '../helpers/Image';
import { useTranslation } from 'react-i18next';
import { MyFileInput } from '../helpers/MyFileInput';
import classNames from 'classnames';

import './ImagePart.scss';
import { useMobile, useWindowDimensions } from '../helpers/CustomHooks';
import { ImageCarousel } from './ImageCarousel';
import { ImageStrip } from './ImageStrip';
import { CropDialog } from './CropDialog';
import { MAX_RECIPE_IMAGES, useImageUpload } from './useImageUpload';

export interface IImagePartProps {
  /** the first image is the main image */
  images: string[];
  editable: boolean;
  className?: string;
  setImages?: (update: (images: string[]) => string[]) => void;
  /** names stored by the api during this edit session */
  onUploaded?: (names: string[]) => void;
}

const unique = (images: string[]) => [...new Set(images)];

export default function ImagePart(props: IImagePartProps) {
  const mobile = useMobile();
  const [t] = useTranslation();
  const { width, height } = useWindowDimensions();
  const upload = useImageUpload();

  const [lightboxIndex, setLightboxIndex] = useState<number>();
  const [dragOver, setDragOver] = useState(false);
  const [cropping, setCropping] = useState<string>();

  const images = props.images;
  const main = images.at(0);

  const addFiles = async (files: File[]) => {
    const names = await upload(files, MAX_RECIPE_IMAGES - images.length);
    if (names.length > 0) {
      props.onUploaded?.(names);
      props.setImages?.((prev) => unique([...prev, ...names]));
    }
  };

  const filesOf = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ''; // the same file can be chosen again
    return files;
  };

  const handleAddFiles = (event: React.ChangeEvent<HTMLInputElement>) =>
    void addFiles(filesOf(event));

  const setImages = (next: string[]) => props.setImages?.(() => next);

  const handleCropped = (name: string) => {
    const old = cropping;
    setCropping(undefined);
    props.onUploaded?.([name]);
    props.setImages?.((prev) => unique(prev.map((image) => (image === old ? name : image))));
  };

  const dropZoneProps = {
    onDragOver: (event: React.DragEvent) => {
      if (event.dataTransfer.types.includes('Files')) {
        event.preventDefault();
        setDragOver(true);
      }
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      void addFiles(Array.from(event.dataTransfer.files));
    },
  };

  if (props.editable) {
    if (typeof main === 'undefined') {
      return (
        <div
          className={classNames('image-drop-zone', { 'drag-over': dragOver })}
          {...dropZoneProps}
        >
          <MyFileInput
            icon="media"
            className="image-button"
            text={t('addImages')}
            multiple={true}
            onInputChange={handleAddFiles}
            hasSelection={false}
          />
          {!mobile && <span className={Classes.TEXT_MUTED}>{t('dropImages')}</span>}
        </div>
      );
    }
    const strip = (
      <ImageStrip
        images={images}
        setImages={setImages}
        onAddFiles={handleAddFiles}
        canAdd={images.length < MAX_RECIPE_IMAGES}
        onCrop={setCropping}
      />
    );
    return (
      <div
        className={classNames(props.className, 'editing', { 'drag-over': dragOver })}
        {...dropZoneProps}
      >
        <MyImage
          size={mobile ? width : height / 2}
          className="main-image"
          fallback={false}
          image={main}
          onClick={() => setCropping(main)}
          imageProps={{ title: t('cropImage') }}
        />
        {strip}
        {images.length > 1 && (
          <div className={classNames(Classes.TEXT_MUTED, Classes.TEXT_SMALL, 'image-hint')}>
            {t('reorderImagesHint')}
          </div>
        )}
        {cropping && (
          <CropDialog
            key={cropping}
            image={cropping}
            onClose={() => setCropping(undefined)}
            onCropped={handleCropped}
          />
        )}
      </div>
    );
  }

  if (typeof main === 'undefined') {
    return null;
  }
  return (
    <div className={props.className}>
      {mobile ? (
        <ImageCarousel
          className="main-carousel"
          images={images}
          size={width}
          onImageClick={setLightboxIndex}
        />
      ) : (
        <>
          <MyImage
            size={height / 2}
            className="main-image"
            image={main}
            fallback={false}
            onClick={() => setLightboxIndex(0)}
          />
          {images.length > 1 && <ImageStrip images={images} onImageClick={setLightboxIndex} />}
        </>
      )}

      <Dialog
        isOpen={typeof lightboxIndex !== 'undefined'}
        onClose={() => setLightboxIndex(undefined)}
        className={classNames('image-dialog', { mobile })}
      >
        <ImageCarousel
          className="lightbox-carousel"
          images={images}
          size={Math.max(width, height)}
          initialIndex={lightboxIndex}
          keyboard={true}
          onImageClick={() => setLightboxIndex(undefined)}
          onBackgroundClick={() => setLightboxIndex(undefined)}
        />
        <Button
          className="lightbox-close"
          icon="cross"
          aria-label={t('close')}
          onClick={() => setLightboxIndex(undefined)}
        />
      </Dialog>
    </div>
  );
}
