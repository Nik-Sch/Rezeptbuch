export interface IApiRecipe {
  title: string;
  categoryId: number;
  ingredients: string;
  description: string;
  /** the first is the main image */
  images?: string[];
  /** unique-recipe links stored before multiple images */
  image?: string;
  date: string;
  id: number;
  userId: number;
}
