/**
 * Mudaala's initial hierarchical product taxonomy.
 *
 * This is deliberately data-shaped: category nodes have stable IDs, parent
 * relationships and optional attribute definitions. Keep legacy category
 * keys as top-level IDs so existing listings and saved searches remain valid.
 * This file is a bootstrap catalogue; merchant-managed taxonomy storage and
 * admin editing are a separate persistence/API integration.
 */
export type TaxonomyAttributeType = 'text' | 'number' | 'boolean' | 'enum'

export interface TaxonomyAttribute {
  key: string
  label: string
  type: TaxonomyAttributeType
  required?: boolean
  options?: readonly string[]
}

export interface TaxonomyNode {
  id: string
  label: string
  parentId: string | null
  attributes?: readonly TaxonomyAttribute[]
}

export const PRODUCT_TAXONOMY: readonly TaxonomyNode[] = [
  { id: 'textiles-clothing', label: 'Clothes & Apparel', parentId: null },
  { id: 'fashion-clothing', label: 'Clothing', parentId: 'textiles-clothing' },
  { id: 'fashion-hoodies', label: 'Hoodies', parentId: 'fashion-clothing', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Nike', 'Adidas', 'Puma', 'New Balance', 'Fila', 'Levi’s', 'H&M', 'Zara'] }, { key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'material', label: 'Material', type: 'text', options: ["Cotton","Polyester","Denim","Leather","Wool","Linen","Silk","Rayon","Spandex","Mixed"] }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Orange', 'Multicolour'] }, { key: 'fit', label: 'Fit', type: 'text', options: ['Slim', 'Regular', 'Relaxed', 'Loose', 'Oversized', 'Straight'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'fashion-dresses', label: 'Dresses', parentId: 'fashion-clothing', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Nike', 'Adidas', 'Puma', 'New Balance', 'Fila', 'Levi’s', 'H&M', 'Zara'] }, { key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'material', label: 'Material', type: 'text', options: ["Cotton","Polyester","Denim","Leather","Wool","Linen","Silk","Rayon","Spandex","Mixed"] }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Orange', 'Multicolour'] }, { key: 'fit', label: 'Fit', type: 'text', options: ['Slim', 'Regular', 'Relaxed', 'Loose', 'Oversized', 'Straight'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'fashion-shirts', label: 'Shirts', parentId: 'fashion-clothing', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Nike', 'Adidas', 'Puma', 'New Balance', 'Fila', 'Levi’s', 'H&M', 'Zara'] }, { key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'material', label: 'Material', type: 'text', options: ["Cotton","Polyester","Denim","Leather","Wool","Linen","Silk","Rayon","Spandex","Mixed"] }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Orange', 'Multicolour'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'fashion-tops', label: 'Other Tops', parentId: 'fashion-clothing', attributes: [{ key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'material', label: 'Material', type: 'text', options: ["Cotton","Polyester","Denim","Leather","Wool","Linen","Silk","Rayon","Spandex","Mixed"] }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Orange', 'Multicolour'] }] },
  { id: 'fashion-trousers', label: 'Trousers & Jeans', parentId: 'fashion-clothing', attributes: [{ key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'waist', label: 'Waist', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ["Cotton","Polyester","Denim","Leather","Wool","Linen","Silk","Rayon","Spandex","Mixed"] }] },
  { id: 'fashion-skirts', label: 'Skirts', parentId: 'fashion-clothing', attributes: [{ key: 'brand', label: 'Brand', type: 'text' }, { key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'waist', label: 'Waist measurement', type: 'text' }, { key: 'length', label: 'Length', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ['Cotton', 'Polyester', 'Denim', 'Leather', 'Wool', 'Linen', 'Silk', 'Rayon', 'Mixed'] }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Multicolour'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'fashion-shoes', label: 'Shoes', parentId: 'textiles-clothing', attributes: [{ key: 'shoeSize', label: 'Shoe size', type: 'text', options: ['EU 36', 'EU 37', 'EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44', 'EU 45', 'EU 46', 'Other size'] }, { key: 'brand', label: 'Brand', type: 'text', options: ['Nike', 'Adidas', 'Puma', 'New Balance', 'Fila', 'Skechers', 'Clarks', 'Bata'] }, { key: 'material', label: 'Material', type: 'text', options: ['Leather', 'Synthetic leather', 'Canvas', 'Mesh', 'Rubber', 'Fabric', 'Mixed'] }, { key: 'shoeType', label: 'Shoe type', type: 'text', options: ['Sneakers', 'Formal', 'School shoes', 'Sandals', 'Boots', 'Heels', 'Flats', 'Slippers'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'fashion-bags', label: 'Bags', parentId: 'textiles-clothing', attributes: [{ key: 'bagType', label: 'Bag type', type: 'text', options: ['Backpack', 'Handbag', 'Shoulder bag', 'Tote', 'Travel bag', 'School bag', 'Laptop bag', 'Wallet'] }, { key: 'brand', label: 'Brand', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ['Leather', 'Canvas', 'Polyester', 'Nylon', 'Cotton', 'Synthetic leather', 'Mixed'] }, { key: 'size', label: 'Size', type: 'text', options: ['Small', 'Medium', 'Large', 'Cabin', 'Travel'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'electronics', label: 'Phones & Electronics', parentId: null },
  { id: 'electronics-phones', label: 'Phones', parentId: 'electronics' },
  { id: 'electronics-smartphones', label: 'Smartphones', parentId: 'electronics-phones', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Samsung', 'Apple', 'Tecno', 'Infinix', 'itel', 'Xiaomi', 'Redmi', 'OPPO', 'vivo', 'Nokia', 'Huawei', 'Google Pixel'] }, { key: 'model', label: 'Model', type: 'text' }, { key: 'storage', label: 'Storage', type: 'enum', options: ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'] }, { key: 'ram', label: 'RAM', type: 'text', options: ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED', 'REFURBISHED'] }, { key: 'network', label: 'Network', type: 'text', options: ['2G', '3G', '4G', '5G', 'Unlocked', 'MTN', 'Airtel'] }] },
  { id: 'electronics-feature-phones', label: 'Feature Phones', parentId: 'electronics-phones', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Nokia', 'Samsung', 'Tecno', 'itel', 'Infinix', 'Energizer'] }, { key: 'model', label: 'Model', type: 'text' }, { key: 'dualSim', label: 'Dual SIM', type: 'boolean' }] },
  { id: 'electronics-computers', label: 'Computers & Laptops', parentId: 'electronics', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Apple', 'Dell', 'HP', 'Lenovo', 'Acer', 'ASUS', 'Microsoft', 'Samsung', 'Toshiba'] }, { key: 'model', label: 'Model', type: 'text' }, { key: 'ram', label: 'RAM', type: 'text', options: ['2 GB', '3 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB', '32 GB'] }, { key: 'storage', label: 'Storage', type: 'text', options: ['64 GB', '128 GB', '256 GB', '512 GB', '1 TB', '2 TB'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED', 'REFURBISHED'] }] },
  { id: 'electronics-accessories', label: 'Accessories & Parts', parentId: 'electronics', attributes: [{ key: 'productType', label: 'Accessory type', type: 'text', options: ['Charger', 'Cable', 'Earphones', 'Headphones', 'Case', 'Screen protector', 'Power bank', 'Memory card', 'Battery', 'Spare part'] }, { key: 'brand', label: 'Brand', type: 'text', options: ['Samsung', 'Apple', 'Tecno', 'Infinix', 'itel', 'Xiaomi', 'Oraimo', 'Anker', 'JBL'] }, { key: 'compatibleWith', label: 'Compatible with', type: 'text' }, { key: 'connector', label: 'Connector / standard', type: 'text', options: ['USB-C', 'Lightning', 'Micro USB', '3.5 mm', 'Bluetooth', 'Universal'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'beauty-personal-care', label: 'Beauty & Personal Care', parentId: null },
  { id: 'beauty-skincare', label: 'Skincare', parentId: 'beauty-personal-care', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Nivea', 'Dove', 'Garnier', 'Vaseline', 'L’Oréal', 'Neutrogena', 'CeraVe', 'The Ordinary'] }, { key: 'skinType', label: 'Skin type', type: 'enum', options: ['OILY', 'DRY', 'COMBINATION', 'SENSITIVE', 'ALL'] }, { key: 'volume', label: 'Size / volume', type: 'text', options: ['30 ml', '50 ml', '100 ml', '150 ml', '200 ml', '250 ml', '500 ml', '1 litre'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'USED'] }] },
  { id: 'beauty-haircare', label: 'Haircare', parentId: 'beauty-personal-care', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Dove', 'Garnier', 'L’Oréal', 'TRESemmé', 'Dark and Lovely', 'Aunt Jackie’s', 'SheaMoisture'] }, { key: 'hairType', label: 'Hair type', type: 'text' }, { key: 'volume', label: 'Size / volume', type: 'text', options: ['30 ml', '50 ml', '100 ml', '150 ml', '200 ml', '250 ml', '500 ml', '1 litre'] }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'USED'] }] },
  { id: 'beauty-fragrance', label: 'Perfume & Fragrance', parentId: 'beauty-personal-care', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Chanel', 'Dior', 'Calvin Klein', 'Hugo Boss', 'Versace', 'Armani', 'Lattafa', 'Armaf'] }, { key: 'volume', label: 'Size / volume', type: 'text', options: ['30 ml', '50 ml', '100 ml', '150 ml', '200 ml', '250 ml', '500 ml', '1 litre'] }, { key: 'fragranceType', label: 'Fragrance type', type: 'text' }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'USED'] }] },
  { id: 'food-groceries', label: 'Food & Groceries', parentId: null },
  { id: 'food-staples', label: 'Staples & Dry Goods', parentId: 'food-groceries', attributes: [{ key: 'productType', label: 'Product', type: 'text' }, { key: 'brand', label: 'Brand', type: 'text' }, { key: 'weight', label: 'Weight / pack size', type: 'text', options: ['250 g', '500 g', '1 kg', '2 kg', '5 kg', '10 kg', '25 kg', '50 kg'] }, { key: 'origin', label: 'Origin', type: 'text' }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Bag', 'Sack', 'Bottle', 'Tin', 'Carton', 'Box', 'Packet', 'Loose'] }] },
  { id: 'food-fresh', label: 'Fresh Food', parentId: 'food-groceries', attributes: [{ key: 'productType', label: 'Produce', type: 'text' }, { key: 'variety', label: 'Variety', type: 'text' }, { key: 'origin', label: 'Origin', type: 'text' }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'freshness', label: 'Form', type: 'enum', options: ['FRESH', 'FROZEN', 'DRIED'] }, { key: 'weight', label: 'Weight / pack size', type: 'text' }] },
  { id: 'home-kitchen', label: 'Home & Kitchen', parentId: null },
  { id: 'home-appliances', label: 'Home Appliances', parentId: 'home-kitchen', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Samsung', 'LG', 'Hisense', 'TCL', 'Ramtons', 'Mika', 'Von', 'Sony'] }, { key: 'model', label: 'Model', type: 'text' }, { key: 'capacity', label: 'Capacity', type: 'text' }, { key: 'power', label: 'Power', type: 'text' }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED', 'REFURBISHED'] }] },
  { id: 'home-cookware', label: 'Cookware & Utensils', parentId: 'home-kitchen', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Ramtons', 'Mika', 'Von', 'Prestige'] }, { key: 'material', label: 'Material', type: 'text', options: ["Stainless steel","Aluminium","Cast iron","Non-stick","Silicone","Glass","Ceramic","Wood","Plastic","Mixed"] }, { key: 'size', label: 'Size', type: 'text', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'] }, { key: 'pieceCount', label: 'Pieces', type: 'number' }] },
  { id: 'hardware-building', label: 'Hardware & Building', parentId: null },
  { id: 'hardware-materials', label: 'Building Materials', parentId: 'hardware-building', attributes: [{ key: 'brand', label: 'Brand', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ['Cement', 'Concrete', 'Sand', 'Aggregate', 'Clay', 'Timber', 'Steel', 'Aluminium', 'PVC', 'Glass', 'Ceramic', 'Tiles', 'Mixed'] }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'size', label: 'Size / dimensions', type: 'text' }, { key: 'unit', label: 'Sale unit', type: 'text' }] },
  { id: 'hardware-tools', label: 'Tools & Equipment', parentId: 'hardware-building', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Bosch', 'Makita', 'Ingco', 'Stanley', 'Total', 'DeWalt'] }, { key: 'model', label: 'Model', type: 'text' }, { key: 'power', label: 'Power', type: 'text' }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'farm-produce', label: 'Farm Produce', parentId: null },
  { id: 'farm-crops', label: 'Crops & Grains', parentId: 'farm-produce', attributes: [{ key: 'variety', label: 'Variety', type: 'text' }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'origin', label: 'Origin', type: 'text' }, { key: 'weight', label: 'Weight / pack size', type: 'text' }] },
  { id: 'farm-livestock', label: 'Livestock', parentId: 'farm-produce', attributes: [{ key: 'breed', label: 'Breed', type: 'text' }, { key: 'age', label: 'Age', type: 'text' }, { key: 'sex', label: 'Sex', type: 'enum', options: ['MALE', 'FEMALE', 'MIXED', 'NOT_STATED'] }, { key: 'healthStatus', label: 'Health status (seller reported)', type: 'enum', options: ['HEALTHY', 'UNDER_TREATMENT', 'NOT_ASSESSED'] }] },
  { id: 'prepared-food-drinks', label: 'Prepared Food & Drinks', parentId: null },
  { id: 'prepared-ready-meals', label: 'Prepared Meals', parentId: 'prepared-food-drinks', attributes: [{ key: 'mealType', label: 'Meal type', type: 'text' }, { key: 'portion', label: 'Portion size', type: 'text', options: ['Single', 'Small', 'Medium', 'Large', 'Family'] }, { key: 'temperature', label: 'Serving temperature', type: 'enum', options: ['HOT', 'CHILLED', 'FROZEN', 'ROOM_TEMPERATURE'] }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Plate', 'Bowl', 'Container', 'Cup', 'Packet', 'Box'] }] },
  { id: 'prepared-baked-snacks', label: 'Baked Goods & Snacks', parentId: 'prepared-food-drinks', attributes: [{ key: 'snackType', label: 'Type', type: 'text' }, { key: 'flavour', label: 'Flavour', type: 'text' }, { key: 'packSize', label: 'Pack size', type: 'text' }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Packet', 'Box', 'Bag', 'Tray', 'Piece'] }] },
  { id: 'prepared-beverages', label: 'Drinks & Beverages', parentId: 'prepared-food-drinks', attributes: [{ key: 'drinkType', label: 'Drink type', type: 'text' }, { key: 'volume', label: 'Size / volume', type: 'text', options: ['250 ml', '300 ml', '330 ml', '500 ml', '750 ml', '1 litre', '1.5 litres', '2 litres', '5 litres'] }, { key: 'flavour', label: 'Flavour', type: 'text' }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Bottle', 'Can', 'Cup', 'Glass', 'Sachet', 'Jug', 'Carton'] }] },
  { id: 'household-essentials', label: 'Household Essentials', parentId: null },
  { id: 'household-cleaning-laundry', label: 'Cleaning & Laundry', parentId: 'household-essentials', attributes: [{ key: 'brand', label: 'Brand', type: 'text', options: ['Omo', 'Ariel', 'Persil', 'Sunlight', 'Jik', 'Harpic', 'Dettol', 'Cif', 'Mukwano'] }, { key: 'productType', label: 'Product type', type: 'text' }, { key: 'scent', label: 'Scent', type: 'text' }, { key: 'packSize', label: 'Pack size', type: 'text' }, { key: 'targetUse', label: 'Use / surface', type: 'text' }] },
  { id: 'household-paper-hygiene', label: 'Paper & Hygiene', parentId: 'household-essentials', attributes: [{ key: 'productType', label: 'Product type', type: 'text' }, { key: 'ply', label: 'Ply', type: 'enum', options: ['1-ply', '2-ply', '3-ply', '4-ply'] }, { key: 'packCount', label: 'Pieces per pack', type: 'number' }, { key: 'size', label: 'Size', type: 'text' }, { key: 'brand', label: 'Brand', type: 'text' }] },
  { id: 'household-daily-use', label: 'Everyday Household Supplies', parentId: 'household-essentials', attributes: [{ key: 'productType', label: 'Product type', type: 'text' }, { key: 'material', label: 'Material', type: 'text' }, { key: 'packSize', label: 'Pack size', type: 'text' }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Multicolour'] }] },
  { id: 'home-decor', label: 'Home Décor & Furniture', parentId: null },
  { id: 'home-decor-furniture', label: 'Furniture', parentId: 'home-decor', attributes: [{ key: 'brand', label: 'Brand', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ['Solid wood', 'MDF', 'Metal', 'Plastic', 'Rattan', 'Glass', 'Fabric', 'Leather', 'Mixed'] }, { key: 'dimensions', label: 'Dimensions', type: 'text' }, { key: 'colour', label: 'Colour', type: 'text' }, { key: 'condition', label: 'Condition', type: 'enum', options: ['NEW', 'LIKE_NEW', 'USED'] }] },
  { id: 'home-decor-textiles', label: 'Home Textiles', parentId: 'home-decor', attributes: [{ key: 'textileType', label: 'Type', type: 'text' }, { key: 'material', label: 'Material', type: 'text', options: ['Cotton', 'Polyester', 'Linen', 'Wool', 'Velvet', 'Mixed'] }, { key: 'size', label: 'Size', type: 'text' }, { key: 'colour', label: 'Colour', type: 'text', options: ['Black', 'White', 'Blue', 'Red', 'Green', 'Yellow', 'Brown', 'Grey', 'Pink', 'Purple', 'Multicolour'] }] },
  { id: 'home-decor-accessories', label: 'Decorative Accessories', parentId: 'home-decor', attributes: [{ key: 'decorType', label: 'Type', type: 'text' }, { key: 'material', label: 'Material', type: 'text' }, { key: 'style', label: 'Style', type: 'text' }, { key: 'dimensions', label: 'Dimensions', type: 'text' }, { key: 'handmade', label: 'Handmade', type: 'boolean' }] },
  { id: 'transport-haulage', label: 'Transport & Haulage', parentId: null },
  { id: 'transport-delivery', label: 'Delivery Services', parentId: 'transport-haulage', attributes: [{ key: 'vehicleType', label: 'Vehicle type', type: 'text' }, { key: 'serviceArea', label: 'Service area', type: 'text' }, { key: 'capacity', label: 'Load capacity', type: 'text' }, { key: 'serviceType', label: 'Delivery type', type: 'text' }] },
  { id: 'transport-haulage-services', label: 'Haulage & Loading', parentId: 'transport-haulage', attributes: [{ key: 'vehicleType', label: 'Vehicle type', type: 'text' }, { key: 'capacity', label: 'Load capacity', type: 'text' }, { key: 'serviceArea', label: 'Service area', type: 'text' }, { key: 'serviceType', label: 'Service provided', type: 'text' }] },
  { id: 'transport-vehicle-hire', label: 'Vehicle Hire', parentId: 'transport-haulage', attributes: [{ key: 'vehicleType', label: 'Vehicle type', type: 'text' }, { key: 'capacity', label: 'Passenger / load capacity', type: 'text' }, { key: 'hirePeriod', label: 'Hire period', type: 'text' }, { key: 'serviceArea', label: 'Service area', type: 'text' }] },
  { id: 'livestock-feed', label: 'Livestock & Feed', parentId: null },
  { id: 'livestock-animal-feed', label: 'Animal Feed', parentId: 'livestock-feed', attributes: [{ key: 'animalType', label: 'For animals', type: 'text' }, { key: 'feedType', label: 'Feed type', type: 'text' }, { key: 'growthStage', label: 'Growth stage', type: 'text' }, { key: 'weight', label: 'Weight / pack size', type: 'text' }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Bag', 'Sack', 'Packet', 'Bale'] }] },
  { id: 'livestock-fodder-hay', label: 'Hay & Fodder', parentId: 'livestock-feed', attributes: [{ key: 'fodderType', label: 'Fodder type', type: 'text' }, { key: 'weight', label: 'Weight / bale size', type: 'text' }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'packaging', label: 'Packaging', type: 'text', options: ['Bale', 'Bundle', 'Sack', 'Loose'] }] },
  { id: 'arts-crafts', label: 'Arts & Crafts', parentId: null },
  { id: 'arts-handmade', label: 'Handmade Crafts', parentId: 'arts-crafts', attributes: [{ key: 'craftType', label: 'Craft type', type: 'text' }, { key: 'material', label: 'Material', type: 'text' }, { key: 'dimensions', label: 'Dimensions', type: 'text' }, { key: 'colour', label: 'Colour', type: 'text' }, { key: 'handmade', label: 'Handmade', type: 'boolean' }] },
  { id: 'arts-paintings', label: 'Paintings & Wall Art', parentId: 'arts-crafts', attributes: [{ key: 'medium', label: 'Medium', type: 'text', options: ['Oil', 'Acrylic', 'Watercolour', 'Ink', 'Mixed media', 'Digital print'] }, { key: 'framed', label: 'Framed', type: 'boolean' }, { key: 'dimensions', label: 'Dimensions', type: 'text' }, { key: 'style', label: 'Style', type: 'text' }] },
  { id: 'arts-pottery', label: 'Pottery & Ceramics', parentId: 'arts-crafts', attributes: [{ key: 'material', label: 'Material', type: 'text', options: ['Clay', 'Ceramic', 'Porcelain', 'Terracotta', 'Stoneware'] }, { key: 'use', label: 'Use', type: 'text', options: ['Decorative', 'Kitchenware', 'Planter', 'Tableware'] }, { key: 'size', label: 'Size', type: 'text' }, { key: 'finish', label: 'Finish', type: 'text' }] },
  { id: 'scrap-recyclables', label: 'Scrap & Recyclables', parentId: null },
  { id: 'scrap-metals', label: 'Metal Scrap', parentId: 'scrap-recyclables', attributes: [{ key: 'material', label: 'Metal type', type: 'enum', options: ['Copper', 'Brass', 'Aluminium', 'Steel', 'Iron', 'Lead', 'Mixed metals'] }, { key: 'form', label: 'Form', type: 'text', options: ['Sheet', 'Wire', 'Pipe', 'Offcuts', 'Turnings', 'Mixed'] }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'weight', label: 'Weight', type: 'text' }] },
  { id: 'scrap-plastics', label: 'Plastic Recyclables', parentId: 'scrap-recyclables', attributes: [{ key: 'material', label: 'Plastic type', type: 'text', options: ['PET', 'HDPE', 'PVC', 'LDPE', 'PP', 'PS', 'Mixed'] }, { key: 'form', label: 'Form', type: 'text', options: ['Bottles', 'Containers', 'Film', 'Crates', 'Offcuts', 'Mixed'] }, { key: 'colour', label: 'Colour', type: 'text' }, { key: 'weight', label: 'Weight', type: 'text' }] },
  { id: 'scrap-paper', label: 'Paper & Cartons', parentId: 'scrap-recyclables', attributes: [{ key: 'material', label: 'Material', type: 'text', options: ['Cardboard', 'Corrugated carton', 'Newspaper', 'Office paper', 'Mixed paper'] }, { key: 'grade', label: 'Grade', type: 'text' }, { key: 'form', label: 'Form', type: 'text', options: ['Bales', 'Loose', 'Bundles', 'Sheets'] }, { key: 'weight', label: 'Weight', type: 'text' }] },
  { id: 'other', label: 'Other', parentId: null },
  { id: 'other-products', label: 'Other Products', parentId: 'other' },
  { id: 'services', label: 'Services', parentId: null },
  { id: 'services-home', label: 'Home & Repair Services', parentId: 'services', attributes: [{ key: 'serviceType', label: 'Service provided', type: 'text' }, { key: 'coverageArea', label: 'Service area', type: 'text' }, { key: 'experience', label: 'Experience', type: 'text' }, { key: 'bookingNotice', label: 'Booking notice', type: 'text' }] },
  { id: 'services-professional', label: 'Professional Services', parentId: 'services', attributes: [{ key: 'serviceType', label: 'Service provided', type: 'text' }, { key: 'specialisation', label: 'Specialisation', type: 'text' }, { key: 'deliveryMode', label: 'Delivery mode', type: 'enum', options: ['IN_PERSON', 'REMOTE', 'BOTH'] }, { key: 'coverageArea', label: 'Service area', type: 'text' }] },
] as const

export function taxonomyChildren(parentId: string | null): TaxonomyNode[] {
  return PRODUCT_TAXONOMY.filter((node) => node.parentId === parentId)
}

export function findTaxonomyNode(id: string): TaxonomyNode | undefined {
  return PRODUCT_TAXONOMY.find((node) => node.id === id)
}

export function isValidTaxonomyPath(parentId: string | null, childId: string): boolean {
  return findTaxonomyNode(childId)?.parentId === parentId
}

export function taxonomyAncestors(id: string): TaxonomyNode[] {
  const result: TaxonomyNode[] = []
  let node = findTaxonomyNode(id)
  while (node) {
    result.unshift(node)
    node = node.parentId ? findTaxonomyNode(node.parentId) : undefined
  }
  return result
}



export interface DisplayTaxonomyAttribute {
  key: string
  label: string
  value: string
}

/**
 * Return only populated, taxonomy-defined values for a public product detail.
 * Unknown keys and malformed values are omitted rather than guessed.
 */
export function displayTaxonomyAttributes(
  taxonomyId: string | null | undefined,
  value: unknown,
): DisplayTaxonomyAttribute[] {
  if (!taxonomyId || value === null || typeof value !== 'object' || Array.isArray(value)) return []
  const node = findTaxonomyNode(taxonomyId)
  if (!node?.attributes?.length) return []

  const record = value as Record<string, unknown>
  return node.attributes.flatMap((attribute) => {
    const raw = record[attribute.key]
    if (raw === null || raw === undefined) return []

    let displayValue: string
    if (attribute.type === 'boolean') {
      if (typeof raw !== 'boolean') return []
      displayValue = raw ? 'Yes' : 'No'
    } else if (attribute.type === 'number') {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return []
      displayValue = String(raw)
    } else if (attribute.type === 'enum') {
      if (typeof raw !== 'string' || !attribute.options?.includes(raw)) return []
      // Preserve catalogue option spelling (for example 128GB); only
      // humanise internal enum tokens such as LIKE_NEW.
      displayValue = raw.includes('_')
        ? raw.toLowerCase()
            .split('_')
            .map((word) => word ? word[0]!.toUpperCase() + word.slice(1) : word)
            .join(' ')
        : raw
    } else {
      if (typeof raw !== 'string' || !raw.trim()) return []
      displayValue = raw.trim()
    }

    return [{ key: attribute.key, label: attribute.label, value: displayValue }]
  })
}

/** Validate only attributes defined by the selected leaf taxonomy node. */
export function isValidTaxonomyAttributes(id: string, value: unknown): boolean {
  const node = findTaxonomyNode(id)
  if (!node) return false
  if (value === null || value === undefined) {
    return !(node.attributes ?? []).some((attribute) => attribute.required)
  }
  if (typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value as Record<string, unknown>)
  const definitions = new Map((node.attributes ?? []).map((attribute) => [attribute.key, attribute]))
  for (const [key, item] of entries) {
    const definition = definitions.get(key)
    if (!definition) return false
    if (definition.type === 'text' && typeof item !== 'string') return false
    if (definition.type === 'number' && (typeof item !== 'number' || !Number.isFinite(item))) return false
    if (definition.type === 'boolean' && typeof item !== 'boolean') return false
    if (definition.type === 'enum' && (typeof item !== 'string' || !definition.options?.includes(item))) return false
  }
  return (node.attributes ?? []).every((attribute) =>
    !attribute.required || (value as Record<string, unknown>)[attribute.key] !== undefined,
  )
}
