import { SchemaType } from '@google/generative-ai';

export function buildGeminiResponseSchema(category, { rag = false } = {}) {
  if (category === 'recipes') {
    const props = {
      title: { type: SchemaType.STRING },
      ingredients: {
        type: SchemaType.ARRAY,
        items: {
          type: SchemaType.OBJECT,
          properties: {
            item: { type: SchemaType.STRING },
            qty: { type: SchemaType.STRING },
            unit: { type: SchemaType.STRING },
          },
          required: ['item', 'qty', 'unit'],
        },
      },
      steps: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
      timeMinutes: { type: SchemaType.NUMBER },
      calories: { type: SchemaType.NUMBER },
      whyRecommended: { type: SchemaType.STRING },
    };
    const required = ['title', 'ingredients', 'steps', 'timeMinutes', 'calories', 'whyRecommended'];

    if (rag) {
      props.sourceRecipeId = { type: SchemaType.STRING };
      props.basedOn = { type: SchemaType.STRING };
      required.push('sourceRecipeId', 'basedOn');
    } else {
      props.estimatedCostRs = { type: SchemaType.NUMBER };
      required.push('estimatedCostRs');
    }

    return {
      type: SchemaType.OBJECT,
      properties: {
        recommendations: {
          type: SchemaType.ARRAY,
          items: { type: SchemaType.OBJECT, properties: props, required },
        },
      },
      required: ['recommendations'],
    };
  }

  if (category === 'fashion') {
    const fashionProps = {
      title: { type: SchemaType.STRING },
      gender: { type: SchemaType.STRING, enum: ['female', 'male', 'unisex'] },
      pieces: {
        type: SchemaType.ARRAY,
        items: {
          type: SchemaType.OBJECT,
          properties: {
            item: { type: SchemaType.STRING },
            notes: { type: SchemaType.STRING },
          },
          required: ['item', 'notes'],
        },
      },
      colorPalette: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
      estimatedCostRs: { type: SchemaType.NUMBER },
      whereToShop: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
      whyRecommended: { type: SchemaType.STRING },
    };
    const fashionRequired = ['title', 'gender', 'pieces', 'colorPalette', 'estimatedCostRs', 'whereToShop', 'whyRecommended'];
    if (rag) {
      fashionProps.catalogItemIds = {
        type: SchemaType.ARRAY,
        items: { type: SchemaType.STRING },
      };
      fashionRequired.push('catalogItemIds');
    }

    return {
      type: SchemaType.OBJECT,
      properties: {
        recommendations: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: fashionProps,
            required: fashionRequired,
          },
        },
      },
      required: ['recommendations'],
    };
  }

  const travelProps = {
    title: { type: SchemaType.STRING },
    destination: { type: SchemaType.STRING },
    highlights: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
    days: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          day: { type: SchemaType.STRING },
          plan: { type: SchemaType.STRING },
        },
        required: ['day', 'plan'],
      },
    },
    estimatedCostRs: { type: SchemaType.NUMBER },
    bestSeason: { type: SchemaType.STRING },
    whyRecommended: { type: SchemaType.STRING },
  };
  const travelRequired = ['title', 'destination', 'highlights', 'days', 'estimatedCostRs', 'bestSeason', 'whyRecommended'];
  if (rag) {
    travelProps.destinationId = { type: SchemaType.STRING };
    travelRequired.push('destinationId');
  }

  return {
    type: SchemaType.OBJECT,
    properties: {
      recommendations: {
        type: SchemaType.ARRAY,
        items: {
          type: SchemaType.OBJECT,
          properties: travelProps,
          required: travelRequired,
        },
      },
    },
    required: ['recommendations'],
  };
}
