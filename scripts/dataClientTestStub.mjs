const stub = {
  from() {
    throw new Error('catalog db not injected');
  },
};
export default stub;
