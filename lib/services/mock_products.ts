import { Product } from '../firebase/converters';

export const MOCK_PRODUCTS: Product[] = [
  {
    id: 'mock-prod-1',
    description: 'Hydrating antioxidant serum for daily skincare.',
    name: 'Glutathione Serum (Demo)',
    category: 'Serum',
    imageUrl: '',
    sellingPrice: 5000,
    buyingPrice: 3000,
    reorder: 5,
    stock: 12,
    branchId: 'calabar',
    branchStocks: [{ branchId: 'calabar', stock: 12, reorder: 5 }, { branchId: 'ucl', stock: 8, reorder: 3 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'mock-prod-2',
    description: 'Brightening cream. Demo product available for checkout.',
    name: 'Vitamin C Cream (Demo)',
    category: 'Cream',
    imageUrl: '',
    sellingPrice: 8500,
    buyingPrice: 6000,
    reorder: 5,
    stock: 2, // Low stock demo
    branchId: 'ucl',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'mock-prod-3', name: 'Daily Gentle Cleanser', description: 'Investor demo cleanser with cross-branch stock.', category: 'Cleanser', imageUrl: '', sellingPrice: 6200, buyingPrice: 3800, reorder: 4, stock: 9, branchId: 'calabar', branchStocks: [{branchId:'calabar',stock:9,reorder:4},{branchId:'ucl',stock:6,reorder:3},{branchId:'ikeja',stock:5,reorder:2}], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
  {
    id: 'mock-prod-4', name: 'Niacinamide Brightening Toner', description: 'Demo toner available to add to cart and purchase.', category: 'Toner', imageUrl: '', sellingPrice: 7400, buyingPrice: 4600, reorder: 3, stock: 7, branchId: 'calabar', branchStocks: [{branchId:'calabar',stock:7,reorder:3},{branchId:'ucl',stock:11,reorder:3},{branchId:'ikeja',stock:4,reorder:2}], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
  {
    id: 'mock-prod-5', name: 'Barrier Repair Moisturizer', description: 'Demo moisturizer for testing full checkout.', category: 'Moisturizer', imageUrl: '', sellingPrice: 9800, buyingPrice: 6100, reorder: 2, stock: 5, branchId: 'calabar', branchStocks: [{branchId:'calabar',stock:5,reorder:2},{branchId:'ucl',stock:3,reorder:2},{branchId:'ikeja',stock:8,reorder:2}], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
  {
    id: 'mock-prod-6', name: 'SPF 50 Daily Sunscreen', description: 'Demo sunscreen with branch-specific inventory.', category: 'Sunscreen', imageUrl: '', sellingPrice: 11200, buyingPrice: 7200, reorder: 3, stock: 10, branchId: 'calabar', branchStocks: [{branchId:'calabar',stock:10,reorder:3},{branchId:'ucl',stock:7,reorder:2},{branchId:'ikeja',stock:6,reorder:2}], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  },
];
