from rezeptbuch.routes import (
    admin,
    categories,
    comments,
    images,
    login,
    push,
    recipes,
    shoppingLists,
    stats,
    uniqueRecipes,
    users,
)

blueprints = [m.bp for m in (login, shoppingLists, push, uniqueRecipes, stats, admin)]
# importing these adds their Flask-RESTful resources to restful.api
resourceModules = (users, recipes, comments, categories, images)
