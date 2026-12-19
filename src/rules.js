const base = 'https://developers.google.com/search/docs/appearance/';
const rule = (page, required, recommended = []) => ({ docs: base + page, required, recommended });
const article = rule('structured-data/article', [], ['headline', 'image', 'datePublished', 'dateModified', 'author']);

// Short property subsets, not a guarantee of eligibility. Alternatives use |.
export const rules = {
  Article: article,
  NewsArticle: article,
  BlogPosting: article,
  Product: rule('structured-data/product-snippet', ['name', 'offers|review|aggregateRating'], ['aggregateRating|review']),
  Offer: rule('structured-data/product-snippet', ['price|priceSpecification.price'], ['priceCurrency|priceSpecification.priceCurrency', 'availability', 'url']),
  AggregateRating: rule('structured-data/review-snippet', ['ratingValue', 'ratingCount|reviewCount', 'itemReviewed'], ['bestRating', 'worstRating']),
  Review: rule('structured-data/review-snippet', ['author', 'reviewRating.ratingValue', 'itemReviewed'], ['datePublished']),
  BreadcrumbList: rule('structured-data/breadcrumb', ['itemListElement']),
  ListItem: rule('structured-data/breadcrumb', ['position', 'name|item.name', 'item']),
  FAQPage: rule('structured-data/faqpage', ['mainEntity']),
  Question: rule('structured-data/faqpage', ['name', 'acceptedAnswer.text']),
  Answer: rule('structured-data/faqpage', ['text']),
  Organization: rule('structured-data/organization', [], ['name', 'url', 'logo']),
  LocalBusiness: rule('structured-data/local-business', ['name', 'address'], ['url', 'telephone', 'openingHoursSpecification']),
  Event: rule('structured-data/event', ['name', 'startDate', 'location', 'location.address', 'location.name'], ['description', 'image', 'offers', 'performer']),
  Recipe: rule('structured-data/recipe', ['name', 'image'], ['author', 'recipeIngredient', 'recipeInstructions', 'totalTime']),
  VideoObject: rule('structured-data/video', ['name', 'thumbnailUrl', 'uploadDate'], ['description', 'contentUrl|embedUrl', 'duration']),
  JobPosting: rule('structured-data/job-posting', ['title', 'description', 'datePosted', 'hiringOrganization', 'jobLocation'], ['validThrough', 'employmentType', 'baseSalary']),
  SoftwareApplication: rule('structured-data/software-app', ['name', 'offers.price', 'aggregateRating|review'], ['applicationCategory', 'operatingSystem']),
  WebSite: rule('site-names', ['name', 'url'], ['alternateName']),
  Person: rule('structured-data/profile-page', ['name|alternateName'], ['image', 'description', 'sameAs']),
};
