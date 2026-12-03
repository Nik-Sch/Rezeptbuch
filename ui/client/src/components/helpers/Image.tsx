import React, { MouseEventHandler } from 'react';
import noRecipe from '../../static/default-images/noRecipe.jpg';
import { useTranslation } from 'react-i18next';
import { ICategory } from '../../util/Network';
import categoryImageMap from '../../util/categoryImageMap';

interface IProps {
  /** image name; undefined renders the category fallback or nothing */
  image: string | undefined;
  category?: ICategory;
  className?: string;
  fallback: boolean;
  size: number;
  onClick?: MouseEventHandler<HTMLImageElement>;
  imageProps?: React.DetailedHTMLProps<React.ImgHTMLAttributes<HTMLImageElement>, HTMLImageElement>;
}

export function imageUrl(image: string, size: number) {
  const realSize = Math.round(size);
  return `/api/images/${image}?w=${realSize}&h=${realSize}`;
}

export function MyImage(props: IProps) {
  const [t] = useTranslation();
  if (!props.image) {
    if (props.fallback) {
      const imageMap = categoryImageMap();
      const id = props.category?.id ?? -1;
      const src = id in imageMap ? imageMap[id] : noRecipe;
      return <img alt={t('altImage')} src={src} loading="lazy" className={props.className} />;
    } else {
      return <></>;
    }
  }
  const image = props.image;
  const srcSet = [1, 1.5, 2, 2.5, 3]
    .map((v) => `${imageUrl(image, v * props.size)} ${v}x`)
    .join(', ');

  return (
    <img
      {...props.imageProps}
      alt={t('altImage')}
      loading="lazy"
      srcSet={srcSet}
      src={imageUrl(image, props.size)}
      className={props.className}
      onClick={props.onClick}
    />
  );
}
