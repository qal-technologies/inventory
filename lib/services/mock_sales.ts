import { Sale } from '../firebase/converters';

export const MOCK_SALES: Sale[] = [
  {
    id: 'mock-sale-1',
    branchId: 'calabar',
    branchName: 'calabar',
    items: [
      { productId: 'p1', name: 'Mock Cleanser', qty: 2, sellingPrice: 2000, buyingPrice: 1500, itemProfit: 1000 },
    ],
    subtotal: 4000,
    discount: 0,
    total: 4000,
    profit: 1000,
    profitMargin: 25,
    status: 'completed',
    createdAt: new Date().toISOString()
  },
  {
    id: 'mock-sale-2',
    branchId: 'ucl',
    branchName: 'ucl',
    items: [
      { productId: 'p2', name: 'Mock Toner', qty: 1, sellingPrice: 3500, buyingPrice: 2000, itemProfit: 1500 },
    ],
    subtotal: 3500,
    discount: 0,
    total: 3500,
    profit: 1500,
    profitMargin: 42,
    status: 'completed',
    createdAt: new Date().toISOString()
  },
  {
    id:'mock-sale-3', branchId:'calabar', branchName:'Calabar', items:[{productId:'mock-prod-3',name:'Daily Gentle Cleanser',qty:1,sellingPrice:6200,buyingPrice:3800,itemProfit:2400}], subtotal:6200,discount:200,total:6000,profit:2200,profitMargin:36.67,status:'completed',createdAt:new Date(Date.now()-86400000).toISOString(),
  },
  {
    id:'mock-sale-4', branchId:'ucl', branchName:'UCL', items:[{productId:'mock-prod-4',name:'Niacinamide Brightening Toner',qty:2,sellingPrice:7400,buyingPrice:4600,itemProfit:5600}], subtotal:14800,discount:0,total:14800,profit:5600,profitMargin:37.84,status:'completed',createdAt:new Date(Date.now()-2*86400000).toISOString(),
  },
  {
    id:'mock-sale-5', branchId:'ikeja', branchName:'Ikeja', items:[{productId:'mock-prod-5',name:'Barrier Repair Moisturizer',qty:1,sellingPrice:9800,buyingPrice:6100,itemProfit:3700}], subtotal:9800,discount:500,total:9300,profit:3200,profitMargin:34.41,status:'completed',createdAt:new Date(Date.now()-3*86400000).toISOString(),
  },
];
