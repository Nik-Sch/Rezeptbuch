import React from 'react';
import { Button } from '@blueprintjs/core';
import { DragDropContext, Draggable, Droppable, DropResult } from '@hello-pangea/dnd';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { MyImage } from '../helpers/Image';
import { MyFileInput } from '../helpers/MyFileInput';

const THUMBNAIL_SIZE = 64;

interface IImageStripProps {
  images: string[];
  /** view mode: open the image */
  onImageClick?: (index: number) => void;
  /** edit mode: drag to reorder (first = main), crop, remove and add */
  setImages?: (images: string[]) => void;
  onCrop?: (image: string) => void;
  onAddFiles?: React.ChangeEventHandler<HTMLInputElement>;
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
      <div className="image-strip">
        {props.images.map((image, index) => (
          <div className="strip-thumbnail" key={image}>
            <MyImage
              image={image}
              size={THUMBNAIL_SIZE}
              fallback={false}
              onClick={() => props.onImageClick?.(index)}
            />
          </div>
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
      <Droppable droppableId="recipe-images" direction="horizontal">
        {(provided) => (
          <div
            className="image-strip editable"
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {props.images.map((image, index) => (
              <Draggable key={image} draggableId={image} index={index}>
                {(dragProvided, snapshot) => (
                  <div
                    className={classNames('strip-thumbnail', {
                      main: index === 0,
                      dragging: snapshot.isDragging,
                    })}
                    ref={dragProvided.innerRef}
                    {...dragProvided.draggableProps}
                    {...dragProvided.dragHandleProps}
                  >
                    <MyImage image={image} size={THUMBNAIL_SIZE} fallback={false} />
                    {props.onCrop && (
                      <Button
                        className="strip-action strip-crop"
                        size="small"
                        icon="crop"
                        title={t('cropImage')}
                        aria-label={t('cropImage')}
                        onClick={() => props.onCrop?.(image)}
                      />
                    )}
                    <Button
                      className="strip-action strip-remove"
                      size="small"
                      icon="cross"
                      intent="danger"
                      title={t('removeImage')}
                      aria-label={t('removeImage')}
                      onClick={() => setImages(props.images.filter((i) => i !== image))}
                    />
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
            {props.canAdd && props.onAddFiles && (
              <MyFileInput
                className="strip-add"
                icon="plus"
                text=""
                multiple={true}
                onInputChange={props.onAddFiles}
                hasSelection={false}
              />
            )}
          </div>
        )}
      </Droppable>
    </DragDropContext>
  );
}
