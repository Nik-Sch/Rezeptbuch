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

blueprints = [
    m.bp
    for m in (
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
]
