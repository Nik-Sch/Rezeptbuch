import { ActionIcon, FileButton, UnstyledButton } from '@mantine/core';
import { IconCrop, IconPlus, IconX } from '@tabler/icons-react';
import { DragDropContext, Draggable, Droppable, DropResult } from '@hello-pangea/dnd';
import { useTranslation } from 'react-i18next';
import { MyImage } from '../helpers/Image';
import classes from './Images.module.css';

const THUMBNAIL_SIZE = 72;

interface IImageStripProps {
  images: string[];
  /** view mode: open the image */
  onImageClick?: (index: number) => void;
  /** edit mode: drag to reorder (first = main), crop, remove and add */
  setImages?: (images: string[]) => void;
  onCrop?: (image: string) => void;
  onAddFiles?: (files: File[]) => void;
  canAdd?: boolean;
}

export function moveImage(images: string[], from: number, to: number) {
  const result = images.slice();
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved);
  return result;
}

export function ImageStrip(props: IImageStripProps) {
  const [t] = useTranslation();
  const setImages = props.setImages;

  if (!setImages) {
    return (
      <div className={`image-strip ${classes.strip}`}>
        {props.images.map((image, index) => (
          <UnstyledButton
            className={`strip-thumbnail ${classes.thumbnail}`}
            key={image}
            onClick={() => props.onImageClick?.(index)}
          >
            <MyImage image={image} size={THUMBNAIL_SIZE} fallback={false} />
          </UnstyledButton>
        ))}
      </div>
    );
  }

  const onDragEnd = (result: DropResult) => {
    if (result.destination) {
      setImages(moveImage(props.images, result.source.index, result.destination.index));
    }
  };

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <Droppable
        droppableId="recipe-images"
        direction="horizontal"
        // Render above the modal so its transform cannot offset the fixed drag preview.
        renderClone={(provided, _, { draggableId }) => (
          <div
            ref={provided.innerRef}
            className={classes.thumbnail}
            data-dragging
            {...provided.draggableProps}
            {...provided.dragHandleProps}
          >
            <MyImage image={draggableId} size={THUMBNAIL_SIZE} fallback={false} />
          </div>
        )}
      >
        {(provided) => (
          <div
            className={`image-strip ${classes.strip}`}
            data-editable
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {props.images.map((image, index) => (
              <Draggable key={image} draggableId={image} index={index}>
                {(dragProvided) => (
                  <div
                    className={`strip-thumbnail ${index === 0 ? 'main' : ''} ${classes.thumbnail}`}
                    data-main={index === 0 || undefined}
                    ref={dragProvided.innerRef}
                    {...dragProvided.draggableProps}
                    {...dragProvided.dragHandleProps}
                  >
                    <MyImage image={image} size={THUMBNAIL_SIZE} fallback={false} />
                    {props.onCrop && (
                      <ActionIcon
                        className={`strip-crop ${classes.action}`}
                        data-side="start"
                        size="md"
                        variant="default"
                        title={t('cropImage')}
                        aria-label={t('cropImage')}
                        onClick={() => props.onCrop?.(image)}
                      >
                        <IconCrop size={16} />
                      </ActionIcon>
                    )}
                    <ActionIcon
                      className={`strip-remove ${classes.action}`}
                      data-side="end"
                      size="md"
                      color="red"
                      title={t('removeImage')}
                      aria-label={t('removeImage')}
                      onClick={() => setImages(props.images.filter((i) => i !== image))}
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
            {props.canAdd && props.onAddFiles && (
              <FileButton onChange={props.onAddFiles} accept="image/*" multiple>
                {(fileProps) => (
                  <ActionIcon
                    {...fileProps}
                    className={`strip-add ${classes.add}`}
                    variant="light"
                    aria-label={t('addImages')}
                  >
                    <IconPlus size={24} />
                  </ActionIcon>
                )}
              </FileButton>
            )}
          </div>
        )}
      </Droppable>
    </DragDropContext>
  );
}
