import React, { useState } from 'react';
import { Classes, PopoverNext, Button, Dialog, H5 } from '@blueprintjs/core';
import { MyImage } from '../helpers/Image';
import { useTranslation } from 'react-i18next';
import { MyFileInput } from '../helpers/MyFileInput';
import classNames from 'classnames';

import './ImagePart.scss';
import { useMobile, useWindowDimensions } from '../helpers/CustomHooks';
import { ImageCarousel } from './ImageCarousel';
import { ImageStrip } from './ImageStrip';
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
  const [isPopoverOpen, setIsPopoverOpen] = useState<boolean>(false);
  const [dragOver, setDragOver] = useState(false);

  const images = props.images;
  const main = images.at(0);

  const uploadFiles = async (files: File[], freeSlots: number) => {
    setIsPopoverOpen(false);
    const names = await upload(files, freeSlots);
    if (names.length > 0) {
      props.onUploaded?.(names);
    }
    return names;
  };

  const addFiles = async (files: File[]) => {
    const names = await uploadFiles(files, MAX_RECIPE_IMAGES - images.length);
    if (names.length > 0) {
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

  const handleReplaceMain = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = filesOf(event).slice(0, 1);
    void uploadFiles(files, 1).then((names) => {
      if (names.length > 0) {
        props.setImages?.((prev) => unique([names[0], ...prev.slice(1)]));
      }
    });
  };

  const handleDeleteMain = () => props.setImages?.((prev) => prev.slice(1));

  const setImages = (next: string[]) => props.setImages?.(() => next);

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
      const files = Array.from(event.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
      void addFiles(files);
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
      />
    );
    if (mobile) {
      return (
        <div className={classNames(props.className, 'editing')}>
          <div className="mobile-edit-wrapper">
            <MyImage size={width} className="mobile-edit-image" fallback={false} image={main} />
            <div className="backdrop">
              <div className="mobile-edit-card">
                <MyFileInput
                  large={true}
                  className="file-input"
                  text={t('changeImage')}
                  onInputChange={handleReplaceMain}
                  hasSelection={false}
                  icon="edit"
                />
                <Button
                  className="delete-image"
                  text={t('delete')}
                  intent="danger"
                  endIcon="delete"
                  size="large"
                  onClick={handleDeleteMain}
                />
              </div>
            </div>
          </div>
          {strip}
        </div>
      );
    }
    return (
      <div
        className={classNames(props.className, 'editing', { 'drag-over': dragOver })}
        {...dropZoneProps}
      >
        <PopoverNext
          popoverClassName={Classes.POPOVER_CONTENT_SIZING}
          interactionKind="click"
          onInteraction={setIsPopoverOpen}
          placement="left"
          isOpen={isPopoverOpen}
          content={
            <div>
              <H5>{t('editImageTitle')}</H5>
              <p>{t('editImageDescription')}</p>
              <div className="popover-edit-image">
                <MyFileInput
                  className="popover-left file-input"
                  text={t('changeImage')}
                  onInputChange={handleReplaceMain}
                  hasSelection={false}
                  icon="edit"
                />
                <Button
                  text={t('delete')}
                  intent="danger"
                  endIcon="delete"
                  className="delete-image"
                  onClick={handleDeleteMain}
                />
              </div>
            </div>
          }
        >
          <MyImage
            size={height / 2}
            className="main-image"
            fallback={false}
            image={main}
            imageProps={{ onMouseOver: () => setIsPopoverOpen(true) }}
          />
        </PopoverNext>
        {strip}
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
        />
      </Dialog>
    </div>
  );
}
