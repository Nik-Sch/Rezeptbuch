import React from 'react';
import { Button, Icon, Tooltip } from '@blueprintjs/core';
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
  /** edit mode: reorder (first = main), remove and add */
  setImages?: (images: string[]) => void;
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
                    {index === 0 ? (
                      <Tooltip content={t('mainImage')} className="strip-action strip-main">
                        <Icon icon="star" intent="warning" />
                      </Tooltip>
                    ) : (
                      <Button
                        className="strip-action strip-main"
                        size="small"
                        icon="star-empty"
                        title={t('makeMainImage')}
                        aria-label={t('makeMainImage')}
                        onClick={() => setImages(moveImage(props.images, index, 0))}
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
