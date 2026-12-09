import { useState } from 'react';
import { Box, Button, FileButton, Text } from '@mantine/core';
import { Carousel } from '@mantine/carousel';
import { Lightbox } from '@mantine/lightbox';
import { useMediaQuery } from '@mantine/hooks';
import { IconPhotoPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { imageUrl, MyImage } from '../helpers/Image';
import { ImageStrip } from './ImageStrip';
import { CropDialog } from './CropDialog';
import { MAX_RECIPE_IMAGES, useImageUpload } from './useImageUpload';
import classes from './Images.module.css';

const MAIN_SIZE = 480;
const LIGHTBOX_SIZE = 2000;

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
  const [t] = useTranslation();
  const phone = useMediaQuery('(max-width: 47.99em)', undefined, {
    getInitialValueInEffect: false,
  });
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
          className={`${props.className ?? ''} image-drop-zone ${classes.dropZone} ${dragOver ? classes.dragOver : ''}`}
          {...dropZoneProps}
        >
          <FileButton onChange={(files) => void addFiles(files)} accept="image/*" multiple>
            {(fileProps) => (
              <Button {...fileProps} leftSection={<IconPhotoPlus size={18} />}>
                {t('addImages')}
              </Button>
            )}
          </FileButton>
          <Text size="sm" c="dimmed" visibleFrom="sm">
            {t('dropImages')}
          </Text>
        </div>
      );
    }
    return (
      <div
        className={`${props.className ?? ''} ${dragOver ? classes.dragOver : ''}`}
        {...dropZoneProps}
      >
        <MyImage
          size={MAIN_SIZE}
          className={`main-image ${classes.mainImage}`}
          fallback={false}
          image={main}
          onClick={() => setCropping(main)}
          imageProps={{ title: t('cropImage') }}
        />
        <ImageStrip
          images={images}
          setImages={(next) => props.setImages?.(() => next)}
          onAddFiles={(files) => void addFiles(files)}
          canAdd={images.length < MAX_RECIPE_IMAGES}
          onCrop={setCropping}
        />
        {images.length > 1 && (
          <Text size="xs" c="dimmed" className="image-hint">
            {t('reorderImagesHint')}
          </Text>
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
    <Box className={props.className}>
      {phone ? (
        <Carousel
          className={`main-carousel ${classes.banner}`}
          withIndicators={images.length > 1}
          withControls={false}
        >
          {images.map((image, index) => (
            <Carousel.Slide key={image}>
              <MyImage
                size={MAIN_SIZE}
                image={image}
                fallback={false}
                onClick={() => setLightboxIndex(index)}
              />
            </Carousel.Slide>
          ))}
        </Carousel>
      ) : (
        <>
          <MyImage
            size={MAIN_SIZE}
            className={`main-image ${classes.mainImage}`}
            image={main}
            fallback={false}
            onClick={() => setLightboxIndex(0)}
          />
          {images.length > 1 && <ImageStrip images={images} onImageClick={setLightboxIndex} />}
        </>
      )}
      <Lightbox
        className="image-dialog"
        opened={typeof lightboxIndex !== 'undefined'}
        onClose={() => setLightboxIndex(undefined)}
        currentIndex={lightboxIndex ?? 0}
        onIndexChange={setLightboxIndex}
        slides={images.map((image) => ({
          src: imageUrl(image, LIGHTBOX_SIZE),
          thumbSrc: imageUrl(image, 150),
          alt: t('altImage'),
        }))}
        withZoom
        withThumbnails={images.length > 1}
        closeOnClickOutside
        labels={{
          lightboxLabel: t('gallery'),
          showThumbnailsLabel: t('showThumbnails'),
          hideThumbnailsLabel: t('hideThumbnails'),
          closeLabel: t('close'),
          previousSlideLabel: t('previousImage'),
          nextSlideLabel: t('nextImage'),
        }}
      />
    </Box>
  );
}
